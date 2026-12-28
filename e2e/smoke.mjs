// Teste de fumaça da interface (modo local, relógio simulado).
// Uso: npx vite build && npx vite preview --port 4173 & node e2e/smoke.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright'); }
const { chromium } = pw;
const URL = process.env.APP_URL || 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Correção de teste' : undefined));
const step = (m) => console.log('✓', m);
async function closeMonth(pg, pct) {
  if (pct != null) await pg.getByLabel('Percentual pago neste mês (%)').fill(String(pct));
  await pg.getByLabel(/Conferi o total de/).check();
  await pg.locator('section.closing').getByRole('button', { name: 'Fechar mês' }).click();
}

await page.clock.install({ time: new Date('2026-12-07T11:30:00Z') }); // seg 08:30 em São Paulo
await page.goto(URL);
await page.getByRole('button', { name: 'Iniciar jornada' }).click();
await page.getByText('Trabalhando').first().waitFor(); step('iniciou jornada');
await page.clock.fastForward('03:30:00');
await page.getByRole('button', { name: 'Sair para almoço' }).click();
await page.getByText('Em pausa').first().waitFor(); step('saiu para almoço');
await page.clock.fastForward('01:30:00');
await page.getByRole('button', { name: 'Retornar do almoço' }).click();
await page.clock.fastForward('05:30:00'); // até 19:00
await page.getByRole('button', { name: 'Encerrar jornada' }).click();
await page.getByText('Jornada encerrada').first().waitFor(); step('encerrou às 19h');
const masked = await page.locator('.stat').allTextContents();
if (!masked.find((s) => s.startsWith('Total previsto')).includes('R$ •••••')) throw new Error('valores deveriam começar ocultos');
await page.getByRole('button', { name: 'Mostrar valores' }).click();
step('valores em R$ ocultos por padrão; olho mostra');
const stats = await page.locator('.stat').allTextContents();
const get = (l) => stats.find((s) => s.startsWith(l));
if (!get('Regular hoje').includes('8h00')) throw new Error('regular hoje: ' + get('Regular hoje'));
if (!get('Adicional hoje').includes('1h00')) throw new Error('adicional hoje: ' + get('Adicional hoje'));
if (!get('Total previsto').includes('16.095,24')) throw new Error('total: ' + get('Total previsto'));
step('painel: 8h regulares, 1h adicional, total R$ 16.095,24');

// atividade adicional com motivo destacado
await page.clock.fastForward('01:00:00');
await page.locator('label.highlight', { hasText: 'Motivo da atividade adicional' }).waitFor();
await page.getByPlaceholder(/incidente/).fill('Chamado #42');
await page.getByRole('button', { name: 'Iniciar atividade adicional' }).click();
await page.clock.fastForward('00:30:00');
await page.getByRole('button', { name: 'Encerrar atividade adicional' }).click();
step('atividade adicional 20h–20h30 com motivo');
const stats2 = await page.locator('.stat').allTextContents();
if (!stats2.find((s) => s.startsWith('Adicional hoje')).includes('1h30')) throw new Error('adicional 1h30');
if (!stats2.find((s) => s.startsWith('Total previsto')).includes('16.142,86')) throw new Error('total 16.142,86: ' + stats2.join('|'));
step('cenário 1h30 adicional → R$ 16.142,86');

// inclusão manual exige motivo
await page.locator('nav.tabs').getByRole('button', { name: /Histórico/ }).click();
await page.locator('.cal-day', { hasText: /^5/ }).first().click(); // sábado 05/12
await page.getByRole('button', { name: '+ Jornada' }).click();
await page.getByRole('button', { name: 'remover' }).click();
await page.getByRole('button', { name: 'Salvar' }).click();
await page.getByText('Informe o motivo').waitFor(); step('inclusão sem motivo bloqueada');
const inputs = page.locator('.modal input[type="datetime-local"]');
await inputs.nth(0).fill('2026-12-05T09:00');
await inputs.nth(1).fill('2026-12-05T12:00');
await page.getByPlaceholder('Ex.: esqueci de registrar a saída').fill('Esqueci de registrar');
await page.getByRole('button', { name: 'Salvar' }).click();
await page.locator('.modal').waitFor({ state: 'detached' });
await page.getByText('09:00–12:00 adicional (3h00)').waitFor(); step('sábado 09h–12h incluído como 3h adicionais');

// sobreposição bloqueada
await page.getByRole('button', { name: '+ Atividade adicional' }).click();
await inputs.nth(0).fill('2026-12-05T11:00');
await inputs.nth(1).fill('2026-12-05T13:00');
await page.getByPlaceholder('Ex.: esqueci de registrar a saída').fill('teste');
await page.getByRole('button', { name: 'Salvar' }).click();
await page.getByText('sobrepõe').waitFor(); step('sobreposição bloqueada');
await page.getByRole('button', { name: 'Cancelar' }).click();

// jornada e atividade adicional no mesmo dia (seg 30/11 não; usa ter 01/12)
await page.locator('.cal-day', { hasText: /^1(?!\d)/ }).first().click();
await page.getByRole('button', { name: '+ Jornada' }).click();
await page.getByPlaceholder('Ex.: esqueci de registrar a saída').fill('Esqueci');
await page.getByRole('button', { name: 'Salvar' }).click();
await page.locator('.modal').waitFor({ state: 'detached' });
await page.getByRole('button', { name: '+ Atividade adicional' }).click();
await page.getByPlaceholder('Ex.: esqueci de registrar a saída').fill('Esqueci');
await page.getByRole('button', { name: 'Salvar' }).click();
await page.locator('.modal').waitFor({ state: 'detached' });
await page.getByText('19:00–21:00 adicional (2h00)').waitFor();
await page.getByText('08:30–12:00 regular (3h30)').waitFor(); step('jornada + adicional no mesmo dia');

// feriados: Natal nacional e feriado municipal cadastrado
const natal = page.locator('.cal-day', { hasText: /^25/ }).first();
if (!(await natal.innerText()).includes('F')) throw new Error('Natal sem marcação');
await page.locator('nav.tabs').getByRole('button', { name: /Ajustes/ }).click();
await page.getByLabel('Nome', { exact: true }).fill('Aniversário da cidade');
await page.locator('section', { hasText: 'Feriados municipais' }).getByLabel('Data').first().fill('2026-12-04');
await page.getByRole('button', { name: 'Adicionar feriado' }).click();
await page.getByText('04/12 (todo ano) · Aniversário da cidade').waitFor();
await page.locator('nav.tabs').getByRole('button', { name: /Histórico/ }).click();
await page.locator('.cal-day', { hasText: /^4/ }).first().click();
await page.getByText('· Aniversário da cidade').waitFor(); step('feriado nacional marcado e municipal cadastrado');

// relatório, fechamento e reabertura
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.getByText('Mês em andamento: o fechamento fica disponível a partir de 31/12/2026').waitFor();
if (await page.locator('section.closing').getByRole('button', { name: 'Fechar mês' }).isEnabled()) throw new Error('fechar mês em andamento habilitado');
step('mês em andamento não pode ser fechado');
await page.clock.fastForward(24 * 24 * 3600 * 1000); // vai para 31/12
await page.locator('nav.tabs').getByRole('button', { name: /Hoje/ }).click();
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.getByText('Total previsto a receber').waitFor();
const total = await page.locator('tr.total td').innerText();
if (!total.includes('16.619,05')) throw new Error('total relatório: ' + total); // 6h30 adicionais
const rowsTxt = await page.locator('.grid-table').first().innerText();
if (!/01\/12 ter\s+Jornada/.test(rowsTxt) || !/Adicional\s+19:00/.test(rowsTxt)) throw new Error('linhas do dia 01: ' + rowsTxt);
step('relatório: dia 01 com jornada e adicional; 6h30 adicionais → R$ 16.619,05');
await page.getByLabel('Percentual pago neste mês (%)').fill('50');
await page.getByText('Para o banco: 3h15').waitFor();
await closeMonth(page);
await page.getByText('Mês fechado em').waitFor();
const tot50 = await page.locator('tr.total td').innerText();
if (!tot50.includes('16.309,52')) throw new Error('total 50%: ' + tot50);
step('mês fechado com 50% pago: 3h15 pagas, 3h15 para o banco, total R$ 16.309,52');
await page.locator('nav.tabs').getByRole('button', { name: /Histórico/ }).click();
if (await page.getByRole('button', { name: '+ Jornada' }).count()) throw new Error('mês fechado permite inclusão');
step('mês fechado bloqueia edição');
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.getByRole('button', { name: 'Reabrir mês' }).click();
await page.getByText('Mês reaberto').waitFor(); step('mês reaberto com motivo');

await page.locator('nav.tabs').getByRole('button', { name: /Ajustes/ }).click();
await page.getByText('Saldo atual: 0h00').waitFor(); step('mês reaberto não conta no saldo do banco');
await page.getByRole('button', { name: 'Histórico de alterações' }).click();
await page.getByText('Reabertura do mês').waitFor();
await page.getByText('Motivo: Esqueci de registrar').waitFor(); step('histórico de alterações registrado');
await page.getByRole('button', { name: 'Fechar' }).click();

// aprovação por link
await page.getByLabel('Nome do aprovador').fill('Gestora Ana');
await page.getByLabel('E-mail do aprovador').fill('ana@cliente.com');
await page.getByRole('button', { name: 'Salvar aprovação' }).click();
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar PDF' }).click()]);
if (!dl.suggestedFilename().endsWith('.pdf')) throw new Error('pdf'); if (process.env.PDF_OUT) await dl.saveAs(process.env.PDF_OUT); step('PDF gerado: ' + dl.suggestedFilename());
await page.getByRole('button', { name: 'Simular aprovação' }).click();
const sim = page.locator('.modal.simulate');
await sim.getByText('Simulação do envio para aprovação').waitFor();
const simText = await sim.innerText();
if (simText.includes('R$')) throw new Error('simulação mostra valores');
if (!simText.includes('Horas adicionais:')) throw new Error('simulação sem horas');
await sim.getByRole('button', { name: 'Aprovar' }).click();
await sim.getByText(/Simulação: na página real/).waitFor();
await sim.getByRole('button', { name: 'Fechar simulação' }).click();
step('simulação de aprovação sem fechar nem enviar, só horas');
await closeMonth(page, 50);
await page.locator('nav.tabs').getByRole('button', { name: /Ajustes/ }).click();
await page.getByText('Saldo atual: 3h15').waitFor(); step('saldo do banco 3h15 após fechamento');
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
await page.getByText('Pedido de aprovação criado').waitFor();
const link = await page.getByLabel('Link de aprovação').inputValue();
const mailto = await page.getByRole('link', { name: 'Abrir e-mail' }).getAttribute('href');
if (!mailto.startsWith('mailto:ana@cliente.com?') || !decodeURIComponent(mailto).includes(link)) throw new Error('mailto: ' + mailto);
if (decodeURIComponent(mailto).includes('R$') || !decodeURIComponent(mailto).includes('Horas para o banco: 3h15') || !decodeURIComponent(mailto).includes('Saldo do banco de horas: 3h15')) throw new Error('e-mail deveria ter horas e banco, sem R$: ' + decodeURIComponent(mailto));
step('pedido criado; e-mail preenchido com o link');
await page.getByRole('button', { name: 'Concluir' }).click();
await page.getByText('Aguardando aprovação').waitFor();

const ap = await page.context().newPage();
ap.on('dialog', (d) => d.accept());
ap.on('pageerror', (e) => errors.push(e.message));
await ap.goto(link);
await ap.getByText('Aprovação de relatório').waitFor();
{ const t = await ap.locator('body').innerText(); if (t.includes('R$') || !t.includes('Saldo do banco de horas')) throw new Error('página de aprovação: ' + t.slice(0, 400)); }
await ap.getByRole('button', { name: 'Solicitar ajuste' }).click();
await ap.getByText('Descreva o ajuste solicitado.').waitFor(); step('ajuste sem comentário bloqueado');
await ap.getByLabel(/Comentário/).fill('Incluir o chamado do sábado');
await ap.getByRole('button', { name: 'Solicitar ajuste' }).click();
await ap.getByText(/Ajuste solicitado por/).waitFor(); step('aprovador solicitou ajuste pelo link');
await page.reload();
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.getByText(/Mês reaberto: Ajuste solicitado por Gestora Ana/).waitFor(); step('ajuste reabriu o mês');
await closeMonth(page, 100);
await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
const link2 = await page.getByLabel('Link de aprovação').inputValue();
await page.getByRole('button', { name: 'Concluir' }).click();
await ap.goto(link); await ap.reload();
await ap.getByText(/Ajuste solicitado por/).waitFor(); step('link antigo não aceita nova resposta');
await ap.goto(link2); await ap.reload();
await ap.getByRole('button', { name: 'Aprovar' }).click();
await ap.getByText(/Aprovado por/).waitFor(); step('aprovado pelo novo link');
await page.reload();
await page.locator('nav.tabs').getByRole('button', { name: /Relatório/ }).click();
await page.locator('strong.ap-aprovado').waitFor(); step('relatório mostra Aprovado');
await page.locator('nav.tabs').getByRole('button', { name: /Ajustes/ }).click();
await page.getByLabel('Tipo').selectOption('-1');
await page.getByLabel('Horas (h:mm)').fill('1:00');
await page.getByLabel('Motivo (obrigatório)').fill('folga');
await page.getByRole('button', { name: 'Registrar ajuste' }).click();
await page.getByText(/Não foi registrado: .*está fechado/).waitFor(); step('débito acima do saldo bloqueado, com aviso ao lado do botão');
await page.getByLabel('Tipo').selectOption('1');
await page.getByLabel('Horas (h:mm)').fill('1:30');
await page.getByLabel('Motivo (obrigatório)').fill('Saldo anterior ao app');
await page.getByRole('button', { name: 'Registrar ajuste' }).click();
await page.getByText('Ajuste registrado: +1h30').waitFor();
await page.getByText('Saldo atual: 1h30').waitFor(); step('ajuste manual de crédito registrado no extrato');
// vigências
await page.getByRole('button', { name: 'Salvar nova vigência' }).click();
await page.getByText('nada a salvar').waitFor(); step('vigência idêntica não é duplicada');
await page.getByLabel('Vigente a partir de').fill('2027-01-01');
await page.getByLabel('Valor fixo mensal (R$)').fill('17000,00');
await page.getByRole('button', { name: 'Salvar nova vigência' }).click();
await page.getByText('Nova vigência salva.').waitFor();
await page.locator('.version.futura').waitFor();
await page.locator('.version.vigente').waitFor(); step('vigências marcadas como vigente e futura');
await page.locator('.version.futura').getByRole('button', { name: 'editar' }).click();
await page.getByLabel('Valor fixo mensal (R$)').fill('18000,00');
await page.getByRole('button', { name: 'Salvar alterações' }).click();
await page.locator('.version.futura', { hasText: 'R$ 18.000,00' }).waitFor(); step('vigência futura editada');
await page.locator('.version.futura').getByRole('button', { name: 'excluir' }).click();
await page.locator('.version.futura').waitFor({ state: 'detached' }); step('vigência futura excluída');
await page.getByRole('button', { name: /Abrir manual/ }).click();
await page.locator('.manual-modal').getByRole('heading', { name: 'Manual do Jornada PJ' }).waitFor();
await page.locator('.manual-toc').getByRole('button', { name: 'Aba Relatório' }).click();
await page.locator('.manual-modal').getByRole('heading', { name: 'Enviar para aprovação' }).waitFor();
if (process.env.MANUAL_SHOT) await page.screenshot({ path: process.env.MANUAL_SHOT });
await page.locator('.manual-modal').getByRole('button', { name: 'Fechar manual' }).first().click();
step('manual aberto em Ajustes, com índice');
await page.getByRole('button', { name: /Abrir manual/ }).click();
await page.locator('.manual-modal').waitFor();
await page.keyboard.press('Escape');
await page.locator('.manual-modal').waitFor({ state: 'detached' });
await page.reload();
await page.locator('nav.tabs button[aria-current="page"]', { hasText: 'Ajustes' }).waitFor();
step('Esc fecha janelas; aba aberta continua após recarregar');
if (await page.locator('.version.vigente').getByRole('button', { name: 'excluir' }).isEnabled()) throw new Error('única vigência excluível');
await page.screenshot({ path: process.env.SHOT || '/tmp/ajustes.png', fullPage: true });
await ap.screenshot({ path: '/tmp/aprovacao.png', fullPage: false });

// horas compensadas sem saldo no banco: abatem das adicionais do mês
{
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await c2.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.clock.install({ time: new Date('2026-12-27T13:00:00Z') });
  await p.goto(URL);
  const tab = (n) => p.locator('nav.tabs').getByRole('button', { name: n }).click();
  await tab(/Histórico/);
  for (const [day, a, b] of [[12, '08:00', '18:00'], [24, '08:00', '12:00']]) {
    await p.locator('.cal-day', { hasText: new RegExp('^' + day) }).first().click();
    await p.getByRole('button', { name: '+ Jornada' }).click();
    await p.getByRole('button', { name: 'remover' }).click();
    const dt = p.locator('.modal input[type="datetime-local"]');
    await dt.nth(0).fill(`2026-12-${day}T${a}`); await dt.nth(1).fill(`2026-12-${day}T${b}`);
    await p.getByPlaceholder('Ex.: esqueci de registrar a saída').fill('teste');
    await p.getByRole('button', { name: 'Salvar' }).click();
    await p.locator('.modal').waitFor({ state: 'detached' });
  }
  await tab(/Ajustes/);
  const bank = p.locator('section', { has: p.getByRole('heading', { name: 'Banco de horas', exact: true }) });
  const debit = async (h) => {
    await bank.getByLabel('Data').fill('2026-12-24'); await bank.getByLabel('Tipo').selectOption('-1');
    await bank.getByLabel('Horas (h:mm)').fill(h); await bank.getByLabel('Motivo (obrigatório)').fill('Compensado Natal');
  };
  await debit('11:00');
  await bank.getByRole('button', { name: 'Registrar ajuste' }).click();
  await p.getByText(/Não há horas suficientes/).waitFor();
  await debit('04:00');
  await p.getByText('Vai sair: 4h00 das adicionais de Dezembro de 2026.').waitFor();
  await bank.getByRole('button', { name: 'Registrar ajuste' }).click();
  await p.getByText('Ajuste registrado: −4h00').waitFor();
  await p.getByText('Saldo atual: 0h00').waitFor();
  if (process.env.COMP_SHOT) await bank.screenshot({ path: process.env.COMP_SHOT + '-ajustes.png' });
  await tab(/Hoje/);
  await p.getByText('10h00 − 4h00 compensadas').waitFor();
  await tab(/Relatório/);
  await p.getByText('para pagar ou guardar').waitFor();
  const t = await p.locator('body').innerText();
  if (!t.includes('16.571,43')) throw new Error('total com compensadas: ' + t);
  const used = await p.locator('.usage-table').innerText();
  if (!/24\/12\/2026\s+quinta\s+4h00\s+Adicionais do mês\s+Compensado Natal/.test(used)) throw new Error('datas gozadas: ' + used);
  if (process.env.COMP_SHOT) {
    await p.locator('article.print-area').screenshot({ path: process.env.COMP_SHOT + '-relatorio.png' });
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Exportar PDF' }).click()]);
    await d.saveAs(process.env.COMP_SHOT + '.pdf');
  }
  await p.getByRole('button', { name: 'Simular aprovação' }).click();
  await p.locator('.modal.simulate .usage-table', { hasText: '24/12/2026' }).waitFor();
  await p.getByRole('button', { name: 'Fechar simulação' }).click();
  if (await p.locator('.shortfall').count()) throw new Error('falta de 24/12 sugerida em dobro');
  if (process.env.COMP_SHOT) await p.locator('section.closing').screenshot({ path: process.env.COMP_SHOT + '-fechamento.png' });
  await tab(/Ajustes/);
  await p.getByRole('button', { name: 'estornar' }).click();
  await p.getByRole('button', { name: 'estornar' }).waitFor({ state: 'detached' });
  await tab(/Relatório/);
  await p.locator('.shortfall').waitFor();
  step('24/12: 4h compensadas abatem das adicionais (R$ 16.571,43), sem dobrar a falta; estorno desfaz');
}

if (errors.length) throw new Error('Erros JS: ' + errors.join('\n'));
await browser.close();
console.log('Interface: todos os passos passaram.');
