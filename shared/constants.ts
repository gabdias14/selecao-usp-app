export const ROLES = ["atleta", "tesoureiro", "tecnico"] as const;
export type Role = (typeof ROLES)[number];

export const EVENT_KINDS = ["treino", "jogo", "outro"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_LABEL: Record<EventKind, string> = {
  treino: "Treino",
  jogo: "Jogo",
  outro: "Compromisso",
};

export const EVENT_EMOJI: Record<EventKind, string> = {
  treino: "🏋️",
  jogo: "🤾",
  outro: "📌",
};

export const ATTENDANCE =["vou", "talvez", "nao_vou"] as const;
export type AttendanceStatus = (typeof ATTENDANCE)[number];

export const ASSET_CATEGORIES = ["bola", "colete", "uniforme", "equipamento", "outro"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_CATEGORY_LABEL: Record<AssetCategory, string> = {
  bola: "⚽ Bolas",
  colete: "🦺 Coletes",
  uniforme: "👕 Uniformes",
  equipamento: "🧰 Equipamentos",
  outro: "📦 Outros",
};

export const ASSET_STATUS = ["em_uso", "desgastado", "perdido", "baixado"] as const;
export type AssetStatus = (typeof ASSET_STATUS)[number];

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  em_uso: "Em uso",
  desgastado: "Desgastado",
  perdido: "Perdido",
  baixado: "Baixado",
};

/** Como o atleta se sentiu depois do treino. */
export const FEELINGS = ["otimo", "tranquilo", "cansado", "exausto", "dolorido"] as const;
export type Feeling = (typeof FEELINGS)[number];

export const FEELING_LABEL: Record<Feeling, string> = {
  otimo: "Ótimo",
  tranquilo: "Tranquilo",
  cansado: "Cansado",
  exausto: "Exausto",
  dolorido: "Com dor",
};

export const FEELING_EMOJI: Record<Feeling, string> = {
  otimo: "🔥",
  tranquilo: "🙂",
  cansado: "😮‍💨",
  exausto: "🥵",
  dolorido: "🤕",
};

export const LEDGER_CATEGORIES = [
  "mensalidade",
  "tecnico",
  "arbitragem",
  "inscricao",
  "material",
  "transporte",
  "evento",
  "outros",
] as const;
export type LedgerCategory = (typeof LEDGER_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<LedgerCategory, string> = {
  mensalidade: "Mensalidade",
  tecnico: "Comissão técnica",
  arbitragem: "Arbitragem",
  inscricao: "Inscrição / federação",
  material: "Material",
  transporte: "Transporte",
  evento: "Evento",
  outros: "Outros",
};

export const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
