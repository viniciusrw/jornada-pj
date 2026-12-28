// Histórico de versões exibido em Ajustes → Novidades. Adicione a nova versão no topo a cada publicação.
export interface Release { version: string; date: string; items: string[] }

export const CHANGELOG: Release[] = [
  { version: '1.11.0', date: '2026-12-27', items: [
    'O relatório lista as datas em que o banco de horas foi gozado, com horas, origem e motivo: na tela, no PDF, no CSV e na página de aprovação.',
    'O saldo mostrado no fechamento já desconta as folgas lançadas no próprio mês.',
    'PDF: corrigido um símbolo estranho na linha do saldo do banco de horas.',
  ] },
  { version: '1.10.0', date: '2026-12-26', items: [
    'Horas compensadas sem saldo no banco: o débito em Ajustes → Banco de horas agora abate das horas adicionais do mês. Se houver saldo, ele é usado primeiro.',
    'As compensadas aparecem na tela Hoje, no fechamento, no relatório e na aprovação, e podem ser estornadas enquanto o mês estiver aberto.',
    'Falta de carga em um dia já compensado não é sugerida de novo no fechamento.',
  ] },
  { version: '1.9.2', date: '2026-12-15', items: [
    'Banco de horas: o resultado do ajuste manual (registrado ou o motivo do erro) aparece logo abaixo do botão.',
    'Campos de horas aceitam também 12h, 12:30h, 2h30min e 45min.',
  ] },
  { version: '1.9.1', date: '2026-12-14', items: [
    'Visual novo com a paleta TI Professional: azul-marinho na moldura, papaia nas ações principais (texto em marinho), azul elétrico nos links e céu nos detalhes sobre o marinho.',
  ] },
  { version: '1.9.0', date: '2026-12-13', items: [
    'Visual novo: moldura escura, cartão do dia em destaque, botões em pílula, fonte Inter e ícones de traço nas abas.',
    'Em Ajustes → Aparência, você escolhe entre o visual novo e o visual clássico (vale para cada aparelho).',
  ] },
  { version: '1.8.1', date: '2026-12-13', items: [
    'Janelas (corrigir, simulação, manual, histórico) fecham com Esc e não deixam a página de fundo rolar.',
    'Contorno de foco visível ao usar teclado e destaque ao passar o mouse nos botões.',
    'Ao recarregar, o app volta para a aba que estava aberta.',
    'Melhorias para leitores de tela (calendário com data completa, avisos anunciados) e cores do modo escuro na barra do navegador.',
  ] },
  { version: '1.8.0', date: '2026-12-11', items: [
    'Manual do aplicativo em Ajustes → Abrir manual: abas, lançamento de horas, histórico, relatório, fechamento, aprovação, banco de horas e vigências.',
  ] },
  { version: '1.7.1', date: '2026-12-11', items: [
    'Aprovação volta a mostrar o banco de horas em horas (pagas no mês, para o banco, resgatadas e saldo). Valores em R$ continuam de fora.',
  ] },
  { version: '1.7.0', date: '2026-12-11', items: [
    'Aprovação mostra só horas: link, e-mail, PDF e CSV enviados ao aprovador não têm valores em R$ nem banco de horas.',
    'Botão “Simular aprovação” no Relatório: mostra o que o aprovador vai receber, sem fechar o mês e sem enviar.',
  ] },
  { version: '1.6.0', date: '2026-12-11', items: [
    'Nova regra de carga diária: as faixas 08h30–12h e 13h30–18h viram sugestão; até 8h no dia útil é regular e só o excedente é adicional.',
    'Registros de “atividade adicional” completam primeiro as 8h do dia; só o excedente é extra. Fim de semana e feriado continuam todo adicionais.',
    'Fechamento: horas que faltaram para as 8h em dias trabalhados são abatidas do banco de horas, se houver saldo. Nunca reduz o valor pago.',
    'Em Ajustes, cada vigência mostra e permite escolher a regra (carga diária ou pelas faixas).',
    'Tela Hoje: valores em R$ ficam ocultos; toque no olho para mostrar ou esconder.',
  ] },
  { version: '1.5.1', date: '2026-12-10', items: [
    'Botão “Sair” (logout) no topo da tela principal.',
  ] },
  { version: '1.5.0', date: '2026-12-10', items: [
    'Atualização automática do app instalado quando sai uma versão nova.',
    'Número da versão e esta lista de novidades em Ajustes.',
    'Fechamento do mês só fica disponível a partir do último dia do mês (antes disso, os valores são prévia).',
    'Botão “Desfazer fechamento (reabrir mês)” mais claro.',
  ] },
  { version: '1.4.0', date: '2026-12-10', items: [
    'Vigências marcadas como Vigente, Futura ou Encerrada, com o período de validade.',
    'Editar e excluir vigências que não afetam meses fechados; duplicatas idênticas podem ser excluídas.',
    'Não permite salvar vigência idêntica à já vigente.',
  ] },
  { version: '1.3.0', date: '2026-12-10', items: [
    'Banco de horas: percentual pago no fechamento, resgates e ajustes manuais com extrato.',
    'Horas do banco guardam o valor do mês de origem; resgates usam as mais antigas primeiro.',
    'Feriados nacionais abonados (trabalho neles é adicional), pontos facultativos opcionais e feriados municipais.',
  ] },
  { version: '1.2.0', date: '2026-12-10', items: [
    'Histórico com botões separados “+ Jornada” e “+ Atividade adicional”.',
    'Aviso de que “corrigir” altera o registro existente.',
  ] },
  { version: '1.1.0', date: '2026-12-10', items: [
    'Aprovação mensal por link enviado pelo seu e-mail, com PDF e CSV.',
    'Aprovador aprova ou solicita ajuste sem precisar de conta; ajuste reabre o mês.',
  ] },
  { version: '1.0.0', date: '2026-12-10', items: [
    'Registro de jornada, pausas e atividades adicionais; cálculo de horas regulares e adicionais.',
    'Histórico com calendário, correções com motivo, relatório mensal, fechamento e sincronização entre dispositivos.',
  ] },
];

export const APP_VERSION = CHANGELOG[0].version;
