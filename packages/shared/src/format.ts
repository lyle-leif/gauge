import type { Snapshot, Totals } from './types'

export const totalTokens = (t: Totals) => t.input + t.output + t.cacheRead + t.cacheWrite

export function fmtTokens(n: number): string {
  // thresholds sit where rounding would otherwise show "1000.0k" instead of "1.0M"
  if (n >= 999.995e6) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 999.95e3) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
  return String(Math.round(n))
}

export const fmtCost = (t: Totals) =>
  t.cost === 0 && t.unpriced > 0 ? 'no price' : `$${t.cost.toFixed(2)}${t.unpriced > 0 ? '+' : ''}`

export function fmtDuration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000))
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h ${min % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

/** A window whose reset time has passed counts as empty again. */
export const currentPercent = (l: { usedPercent: number; resetsAt: number | null }, now = Date.now()) =>
  l.resetsAt !== null && l.resetsAt <= now ? 0 : Math.min(100, Math.max(0, l.usedPercent))

export type Mood = 'ok' | 'warn' | 'hot' | 'unknown'

export const moodFor = (percent: number): Mood => (percent >= 80 ? 'hot' : percent >= 50 ? 'warn' : 'ok')

/** The fullest limit across all tools. */
export function worstLimit(snapshot: Snapshot | null, now = Date.now()) {
  let worst: { tool: string; label: string; percent: number } | null = null
  for (const tool of snapshot?.tools ?? []) {
    for (const limit of tool.limits) {
      const percent = currentPercent(limit, now)
      if (!worst || percent > worst.percent) worst = { tool: tool.name, label: limit.label, percent }
    }
  }
  return worst
}
