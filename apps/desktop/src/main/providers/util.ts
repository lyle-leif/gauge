import type { InfoItem, LimitWindow, ToolSnapshot, ToolStatus } from '@gauge/shared'
import { stat } from 'node:fs/promises'
import { emptyTotals } from '../usage'

export const exists = (path: string) => stat(path).then(() => true, () => false)

/** A card with limits and info lines but no token counts. */
export function card(fields: {
  id: string
  name: string
  status?: ToolStatus
  plan?: string | null
  note?: string | null
  limits?: LimitWindow[]
  items?: InfoItem[]
}): ToolSnapshot {
  const limits = fields.limits ?? []
  return {
    id: fields.id,
    name: fields.name,
    status: fields.status ?? 'ok',
    plan: fields.plan ?? null,
    note: fields.note ?? null,
    limits,
    limitsAsOf: limits.length ? Date.now() : null,
    hasTokenData: false,
    today: emptyTotals(),
    week: emptyTotals(),
    models: [],
    items: fields.items
  }
}

export class HttpError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`)
  }
}

export async function getJson<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 10000): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new HttpError(res.status)
  return (await res.json()) as T
}

export const money = (usd: number) => `$${usd.toFixed(2)}`

/** First moment of next month, UTC. */
export function nextMonthUtc(now = new Date()) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
}

export const monthStartUtc = (now = new Date()) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)

/** Remembers a slow-changing result for `ms`, keyed by the settings it was made from. */
export function cached<T>(ms: number) {
  let entry: { key: string; at: number; value: T } | null = null
  return async (key: string, make: () => Promise<T>): Promise<T> => {
    if (entry && entry.key === key && Date.now() - entry.at < ms) return entry.value
    const value = await make()
    entry = { key, at: Date.now(), value }
    return value
  }
}
