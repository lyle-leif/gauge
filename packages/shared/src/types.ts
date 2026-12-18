/** Built-in ids: claude, codex, antigravity, cursor, copilot, openrouter, openai-api, anthropic-api, ollama. Add-ons use "x-<file name>". */
export type ToolId = string

export interface LimitWindow {
  label: string
  usedPercent: number
  /** epoch ms */
  resetsAt: number | null
}

export interface Totals {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** estimate at API list prices */
  cost: number
  /** tokens from models with no known price (left out of cost) */
  unpriced: number
}

export interface ModelUsage {
  model: string
  today: Totals
  week: Totals
}

/** A free-form line on a card, e.g. "Credits left: $12.40". */
export interface InfoItem {
  label: string
  value: string
}

export type ToolStatus = 'ok' | 'not-found' | 'needs-setup' | 'error'

/** Another account of the same tool, with the last limits seen while it was signed in. */
export interface AccountSummary {
  /** the user's name for it, or a masked email */
  name: string
  limits: LimitWindow[]
  limitsAsOf: number | null
  today: Totals
  week: Totals
}

export interface ToolSnapshot {
  id: ToolId
  name: string
  status?: ToolStatus
  plan: string | null
  note: string | null
  limits: LimitWindow[]
  /** when the limits were read, epoch ms */
  limitsAsOf: number | null
  hasTokenData: boolean
  today: Totals
  week: Totals
  models: ModelUsage[]
  items?: InfoItem[]
  /** the signed-in account: its name or masked email. limits, today, week and models are this account's. */
  account?: string
  others?: AccountSummary[]
  /** usage from before Gauge could tell which account was signed in */
  earlier?: { today: Totals; week: Totals }
}

export interface Snapshot {
  version: 1
  generatedAt: number
  tools: ToolSnapshot[]
}
