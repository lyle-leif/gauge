import type { AccountSummary, InfoItem, LimitWindow, ModelUsage, Snapshot, ToolSnapshot, ToolStatus, Totals } from './types'

// Rebuilds data field by field, so nothing outside the Snapshot shape gets through.
// Used by the relay for uploads and by the desktop app for add-on output.

class Invalid extends Error {}

const num = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Invalid()
  return v
}
const str = (v: unknown, max = 120) => {
  if (typeof v !== 'string' || v.length > max) throw new Invalid()
  return v
}
const obj = (v: unknown) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalid()
  return v as Record<string, unknown>
}
const list = <T>(v: unknown, max: number, each: (item: unknown) => T) => {
  if (!Array.isArray(v) || v.length > max) throw new Invalid()
  return v.map(each)
}
const orNull = <T>(v: unknown, each: (item: unknown) => T) => (v === null || v === undefined ? null : each(v))

const STATUSES: ToolStatus[] = ['ok', 'not-found', 'needs-setup', 'error']
export const TOOL_ID = /^[a-z0-9-]{1,32}$/

const totals = (v: unknown): Totals => {
  const t = obj(v)
  return { input: num(t.input), output: num(t.output), cacheRead: num(t.cacheRead), cacheWrite: num(t.cacheWrite), cost: num(t.cost), unpriced: num(t.unpriced) }
}
const limit = (v: unknown): LimitWindow => {
  const l = obj(v)
  return { label: str(l.label, 60), usedPercent: num(l.usedPercent), resetsAt: orNull(l.resetsAt, num) }
}
const model = (v: unknown): ModelUsage => {
  const m = obj(v)
  return { model: str(m.model, 80), today: totals(m.today), week: totals(m.week) }
}
const item = (v: unknown): InfoItem => {
  const i = obj(v)
  return { label: str(i.label, 60), value: str(i.value, 80) }
}

const account = (v: unknown): AccountSummary => {
  const a = obj(v)
  return { name: str(a.name, 80), limits: list(a.limits, 10, limit), limitsAsOf: orNull(a.limitsAsOf, num), today: totals(a.today), week: totals(a.week) }
}
const earlier = (v: unknown) => {
  const e = obj(v)
  return { today: totals(e.today), week: totals(e.week) }
}

export const emptyTotals = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0 })

function tool(v: unknown): ToolSnapshot {
  const t = obj(v)
  const id = str(t.id, 32)
  if (!TOOL_ID.test(id)) throw new Invalid()
  const status = t.status === undefined ? undefined : str(t.status, 20)
  if (status !== undefined && !STATUSES.includes(status as ToolStatus)) throw new Invalid()
  return {
    id,
    name: str(t.name, 40),
    status: status as ToolStatus | undefined,
    plan: orNull(t.plan, (p) => str(p, 40)),
    note: orNull(t.note, (n) => str(n, 160)),
    limits: list(t.limits, 10, limit),
    limitsAsOf: orNull(t.limitsAsOf, num),
    hasTokenData: t.hasTokenData === true,
    today: t.today === undefined ? emptyTotals() : totals(t.today),
    week: t.week === undefined ? emptyTotals() : totals(t.week),
    models: t.models === undefined ? [] : list(t.models, 30, model),
    items: t.items === undefined ? undefined : list(t.items, 12, item),
    account: t.account === undefined ? undefined : str(t.account, 80),
    others: t.others === undefined ? undefined : list(t.others, 5, account),
    earlier: t.earlier === undefined ? undefined : earlier(t.earlier)
  }
}

function attempt<T>(fn: () => T): T | null {
  try {
    return fn()
  } catch (error) {
    if (error instanceof Invalid) return null
    throw error
  }
}

/** A single card, e.g. from an add-on. Optional fields may be left out. */
export const parseTool = (v: unknown): ToolSnapshot | null => attempt(() => tool(v))

export const parseSnapshot = (v: unknown): Snapshot | null =>
  attempt(() => {
    const s = obj(v)
    if (s.version !== 1) throw new Invalid()
    return { version: 1 as const, generatedAt: num(s.generatedAt), tools: list(s.tools, 20, tool) }
  })
