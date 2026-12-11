export interface TimeRange { start: string; end: string } // "HH:MM"

export interface SettingsVersion {
  id?: string;
  effectiveFrom: string;          // YYYY-MM-DD (data local)
  monthlyFeeCents: number;        // 1600000
  divisorHours: number;           // 168
  timezone: string;               // America/Sao_Paulo
  /** índice 0 = domingo ... 6 = sábado */
  schedule: TimeRange[][];
  /**
   * Regra de apuração: 'diaria' = carga diária (soma das faixas do dia, ex. 8h) é regular e só o excedente é adicional;
   * as faixas são sugestão e definem a carga. 'faixas' = classificação pelo horário (regra original).
   * Ausente = 'faixas' (vigências e fechamentos antigos).
   */
  rule?: 'faixas' | 'diaria';
  /** Na regra diária: atividade adicional (sessão iniciada como adicional) é sempre extra e não completa a carga. Padrão: false (completa a carga primeiro). */
  extraAlwaysAdditional?: boolean;
  /** Feriados (data → nome) em que não há faixa regular: todo trabalho é adicional. Anexado pelo app. */
  holidays?: Record<string, string>;
}

export type BreakKind = 'almoco' | 'outra';
export type SessionKind = 'jornada' | 'adicional';

export interface Break {
  id: string;
  start: number;          // epoch ms
  end: number | null;
  kind: BreakKind;
  note?: string;
}

export interface WorkSession {
  id: string;
  start: number;          // epoch ms
  end: number | null;
  kind: SessionKind;
  note?: string;          // observações / motivo da atividade adicional
  breaks: Break[];
}

export type Category = 'regular' | 'adicional';

export interface Segment {
  sessionId: string;
  date: string;           // data local do trecho
  start: number;
  end: number;
  category: Category;
  seconds: number;
}

export const DEFAULT_SETTINGS: SettingsVersion = {
  effectiveFrom: '2000-01-01',
  rule: 'diaria',
  extraAlwaysAdditional: false,
  monthlyFeeCents: 1_600_000,
  divisorHours: 168,
  timezone: 'America/Sao_Paulo',
  schedule: [
    [],
    [{ start: '08:30', end: '12:00' }, { start: '13:30', end: '18:00' }],
    [{ start: '08:30', end: '12:00' }, { start: '13:30', end: '18:00' }],
    [{ start: '08:30', end: '12:00' }, { start: '13:30', end: '18:00' }],
    [{ start: '08:30', end: '12:00' }, { start: '13:30', end: '18:00' }],
    [{ start: '08:30', end: '12:00' }, { start: '13:30', end: '18:00' }],
    [],
  ],
};
