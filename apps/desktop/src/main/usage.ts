import type { ModelUsage, Totals } from '@gauge/shared'
import pricing from './pricing.json'

export interface UsageRecord {
  ts: number
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** part of cacheWrite billed at the 1-hour rate */
  write1h: number
  /** a model with no list price, estimated at this model's rates */
  priceAs?: string
}

interface Rate { input: number; output: number; cacheRead: number; cacheWrite: number; write1h?: number; longAbove?: number; long?: Rate }

function rateFor(model: string): Rate | null {
  // Exact id, or the same id followed by a date stamp. "gpt-5.5-pro" must not borrow "gpt-5.5".
  const id = model.replace(/-\d{8}$/, '')
  return id === '_comment' ? null : ((pricing as unknown as Record<string, Rate>)[id] ?? null)
}

export function costOf(r: UsageRecord): number | null {
  let rate = rateFor(r.model) ?? (r.priceAs ? rateFor(r.priceAs) : null)
  if (!rate) return null
  if (rate.longAbove && rate.long && r.input + r.cacheRead + r.cacheWrite > rate.longAbove) rate = rate.long
  return (
    (r.input * rate.input +
      r.output * rate.output +
      r.cacheRead * rate.cacheRead +
      (r.cacheWrite - r.write1h) * rate.cacheWrite +
      r.write1h * (rate.write1h ?? rate.cacheWrite)) / 1e6
  )
}

export const emptyTotals = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0 })

function add(t: Totals, r: UsageRecord, cost: number | null) {
  t.input += r.input
  t.output += r.output
  t.cacheRead += r.cacheRead
  t.cacheWrite += r.cacheWrite
  if (cost === null) t.unpriced += r.input + r.output + r.cacheRead + r.cacheWrite
  else t.cost += cost
}

/** Local midnight today, and local midnight six days earlier. */
export function periods(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime()
  return { today, week }
}

export function aggregate(records: Iterable<UsageRecord>) {
  const { today: todayStart, week: weekStart } = periods()
  const today = emptyTotals()
  const week = emptyTotals()
  const models = new Map<string, ModelUsage>()
  for (const r of records) {
    if (r.ts < weekStart) continue
    let m = models.get(r.model)
    if (!m) models.set(r.model, (m = { model: r.model, today: emptyTotals(), week: emptyTotals() }))
    const cost = costOf(r)
    add(week, r, cost)
    add(m.week, r, cost)
    if (r.ts >= todayStart) {
      add(today, r, cost)
      add(m.today, r, cost)
    }
  }
  const size = (t: Totals) => t.input + t.output + t.cacheRead + t.cacheWrite
  return { today, week, models: [...models.values()].sort((a, b) => size(b.week) - size(a.week)) }
}
