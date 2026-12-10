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
const stats = await page.locator('.stat').allInnerTexts();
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
const stats2 = await page.locator('.stat').allInnerTexts();
if (!stats2.find((s) => s.startsWith('Adicional hoje')).includes('1h30')) throw new Error('adicional 1h30');
if (!stats2.find((s) => s.startsWith('Total previsto')).includes('16.142,86')) throw new Error('total 16.142,86: ' + stats2.join('|'));
step('cenário 1h30 adicional → R$ 16.142,86');

// inclusão manual exige motivo
await page.getByRole('button', { name: /Histórico/ }).click();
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

// relatório, fechamento e reabertura
await page.getByRole('button', { name: /Relatório/ }).click();
await page.getByText('Total previsto a receber').waitFor();
const total = await page.locator('tr.total td').innerText();
if (!total.includes('16.619,05')) throw new Error('total relatório: ' + total); // 6h30 adicionais
const rowsTxt = await page.locator('.grid-table').first().innerText();
if (!/01\/12 ter\s+Jornada/.test(rowsTxt) || !/Adicional\s+19:00/.test(rowsTxt)) throw new Error('linhas do dia 01: ' + rowsTxt);
step('relatório: dia 01 com jornada e adicional; 6h30 adicionais → R$ 16.619,05');
await page.getByRole('button', { name: 'Fechar mês' }).click();
await page.getByText('Mês fechado em').waitFor(); step('mês fechado');
await page.getByRole('button', { name: /Histórico/ }).click();
if (await page.getByRole('button', { name: '+ Jornada' }).count()) throw new Error('mês fechado permite inclusão');
step('mês fechado bloqueia edição');
await page.getByRole('button', { name: /Relatório/ }).click();
await page.getByRole('button', { name: 'Reabrir mês' }).click();
await page.getByText('Mês reaberto').waitFor(); step('mês reaberto com motivo');

await page.getByRole('button', { name: /Ajustes/ }).click();
await page.getByRole('button', { name: 'Histórico de alterações' }).click();
await page.getByText('Reabertura do mês').waitFor();
await page.getByText('Motivo: Esqueci de registrar').waitFor(); step('histórico de alterações registrado');
await page.getByRole('button', { name: 'Fechar' }).click();

// aprovação por link
await page.getByLabel('Nome do aprovador').fill('Gestora Ana');
await page.getByLabel('E-mail do aprovador').fill('ana@cliente.com');
await page.getByRole('button', { name: 'Salvar aprovação' }).click();
await page.getByRole('button', { name: /Relatório/ }).click();
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar PDF' }).click()]);
if (!dl.suggestedFilename().endsWith('.pdf')) throw new Error('pdf'); if (process.env.PDF_OUT) await dl.saveAs(process.env.PDF_OUT); step('PDF gerado: ' + dl.suggestedFilename());
await page.getByRole('button', { name: 'Fechar mês' }).click();
await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
await page.getByText('Pedido de aprovação criado').waitFor();
const link = await page.getByLabel('Link de aprovação').inputValue();
const mailto = await page.getByRole('link', { name: 'Abrir e-mail' }).getAttribute('href');
if (!mailto.startsWith('mailto:ana@cliente.com?') || !decodeURIComponent(mailto).includes(link)) throw new Error('mailto: ' + mailto);
step('pedido criado; e-mail preenchido com o link');
await page.getByRole('button', { name: 'Concluir' }).click();
await page.getByText('Aguardando aprovação').waitFor();

const ap = await page.context().newPage();
ap.on('dialog', (d) => d.accept());
ap.on('pageerror', (e) => errors.push(e.message));
await ap.goto(link);
await ap.getByText('Aprovação de relatório').waitFor();
await ap.getByRole('button', { name: 'Solicitar ajuste' }).click();
await ap.getByText('Descreva o ajuste solicitado.').waitFor(); step('ajuste sem comentário bloqueado');
await ap.getByLabel(/Comentário/).fill('Incluir o chamado do sábado');
await ap.getByRole('button', { name: 'Solicitar ajuste' }).click();
await ap.getByText(/Ajuste solicitado por/).waitFor(); step('aprovador solicitou ajuste pelo link');
await page.reload();
await page.getByRole('button', { name: /Relatório/ }).click();
await page.getByText(/Mês reaberto: Ajuste solicitado por Gestora Ana/).waitFor(); step('ajuste reabriu o mês');
await page.getByRole('button', { name: 'Fechar mês' }).click();
await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
const link2 = await page.getByLabel('Link de aprovação').inputValue();
await page.getByRole('button', { name: 'Concluir' }).click();
await ap.goto(link); await ap.reload();
await ap.getByText(/Ajuste solicitado por/).waitFor(); step('link antigo não aceita nova resposta');
await ap.goto(link2); await ap.reload();
await ap.getByRole('button', { name: 'Aprovar' }).click();
await ap.getByText(/Aprovado por/).waitFor(); step('aprovado pelo novo link');
await page.reload();
await page.getByRole('button', { name: /Relatório/ }).click();
await page.locator('strong.ap-aprovado').waitFor(); step('relatório mostra Aprovado');
await page.screenshot({ path: process.env.SHOT || '/tmp/ajustes.png', fullPage: true });
await ap.screenshot({ path: '/tmp/aprovacao.png', fullPage: false });

if (errors.length) throw new Error('Erros JS: ' + errors.join('\n'));
await browser.close();
console.log('Interface: todos os passos passaram.');
