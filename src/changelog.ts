// Histórico de versões exibido em Ajustes → Novidades. Adicione a nova versão no topo a cada publicação.
export interface Release { version: string; date: string; items: string[] }

export const CHANGELOG: Release[] = [
  { version: '1.5.1', date: '2026-12-10', items: [
    'Botão "Sair" (logout) no topo da tela principal.',
  ] },
  { version: '1.5.0', date: '2026-12-10', items: [
    'Atualização automática do app instalado quando sai uma versão nova.',
    'Número da versão e esta lista de novidades em Ajustes.',
    'Fechamento do mês só fica disponível a partir do último dia do mês (antes disso, os valores são prévia).',
    'Botão "Desfazer fechamento (reabrir mês)" mais claro.',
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
    'Histórico com botões separados "+ Jornada" e "+ Atividade adicional".',
    'Aviso de que "corrigir" altera o registro existente.',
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
