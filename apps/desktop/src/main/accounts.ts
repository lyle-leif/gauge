// Which account was signed in when. Plain Node, so `npm run snapshot` works without Electron:
// until initAccounts() is called, everything is kept in memory only.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AccountSummary, LimitWindow, ToolSnapshot } from '@gauge/shared'
import type { AccountInfo, AccountToolId, ToolAccounts } from './account-types'
import type { Identity } from './identity'
import { aggregate, emptyTotals, type UsageRecord } from './usage'

interface Account {
  name: string | null
  email: string
  plan: string | null
  firstSeen: number
  lastSeen: number
  hidden?: boolean
  limits: LimitWindow[]
  limitsAsOf: number | null
}

interface ToolState {
  accounts: Record<string, Account>
  switches: { key: string; at: number }[]
}

const TOOLS: AccountToolId[] = ['claude', 'codex', 'antigravity']
const MAX_SWITCHES = 200
const MAX_OTHERS = 5

let path: string | null = null
let data: Partial<Record<AccountToolId, ToolState>> = {}

export function initAccounts(file: string) {
  path = file
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    data = {}
    // keep a damaged file for repair instead of overwriting it with an empty one
    if (existsSync(file)) renameSync(file, `${file}.damaged`)
  }
}

function save() {
  if (!path) return
  try {
    mkdirSync(dirname(path), { recursive: true })
    // written aside first, so a crash mid-write cannot leave half a file
    writeFileSync(`${path}.tmp`, JSON.stringify(data))
    renameSync(`${path}.tmp`, path)
  } catch (error) {
    console.error('could not save accounts', error)
  }
}

const state = (tool: AccountToolId): ToolState => (data[tool] ??= { accounts: {}, switches: [] })

/**
 * Call with whoever is signed in now; returns the active account's key.
 * With no identity (signed out, app closed) the last known one stays active.
 */
export function observe(tool: AccountToolId, identity: Identity | null, now = Date.now()): string | null {
  const t = state(tool)
  const last = t.switches.at(-1)
  if (!identity) return last?.key ?? null

  const previous = last ? t.accounts[last.key] : undefined
  const account = (t.accounts[identity.key] ??= { name: null, email: '', plan: null, firstSeen: now, lastSeen: now, limits: [], limitsAsOf: null })
  account.email = identity.email || account.email
  account.plan = identity.plan ?? account.plan

  if (last?.key !== identity.key) {
    // A login time, or else the login file's modified time, dates the switch. It cannot be earlier than the
    // last moment the previous account was seen: going back to an account can carry its original login time.
    let at = identity.loginAt ?? (previous ? (identity.changedAt ?? now) : now)
    if (previous) at = Math.max(at, previous.lastSeen)
    at = Math.min(at, now)
    if (last) at = Math.max(at, last.at + 1)
    t.switches = [...t.switches, { key: identity.key, at }].slice(-MAX_SWITCHES)
  }
  account.lastSeen = now
  save()
  return identity.key
}

/**
 * The account signed in at `ts`. While only one account has ever been seen, everything is its own;
 * once there are more, what happened before the first one is nobody's (null).
 */
export function accountAt(tool: AccountToolId, ts: number): string | null {
  const { switches, accounts } = state(tool)
  const keys = Object.keys(accounts)
  if (keys.length === 1) return keys[0]
  for (let i = switches.length - 1; i >= 0; i--) if (switches[i].at <= ts) return switches[i].key
  return null
}

/** Remembers an account's limits, unless a newer reading is already stored. */
export function saveLimits(tool: AccountToolId, key: string, limits: LimitWindow[], asOf: number) {
  const account = state(tool).accounts[key]
  if (!account || (account.limitsAsOf ?? 0) >= asOf) return
  account.limits = limits
  account.limitsAsOf = asOf
  save()
}

export const storedLimits = (tool: AccountToolId, key: string) => {
  const account = state(tool).accounts[key]
  return { limits: account?.limits ?? [], limitsAsOf: account?.limitsAsOf ?? null, plan: account?.plan ?? null }
}

/** y***@gmail.com — full addresses stay on this PC. */
export function maskEmail(email: string) {
  const at = email.indexOf('@')
  return at > 0 ? `${email[0]}***${email.slice(at)}` : ''
}

const label = (a: Account) => a.name || maskEmail(a.email) || (a.plan === 'API key' ? 'API key' : 'Unnamed account')

/**
 * The account fields of a card: the active account's usage, the other accounts, and usage nobody can be named for.
 * With no account ever seen, everything is counted together as before.
 */
export function accountView(tool: AccountToolId, active: string | null, records: UsageRecord[]) {
  const t = state(tool)
  const current = active ? t.accounts[active] : undefined
  if (!current) return aggregate(records) satisfies Partial<ToolSnapshot>

  const byKey = new Map<string | null, UsageRecord[]>()
  for (const r of records) {
    const key = accountAt(tool, r.ts)
    const list = byKey.get(key)
    if (list) list.push(r)
    else byKey.set(key, [r])
  }

  const others: AccountSummary[] = Object.entries(t.accounts)
    .filter(([key, a]) => key !== active && !a.hidden)
    .sort(([, a], [, b]) => b.lastSeen - a.lastSeen)
    .slice(0, MAX_OTHERS)
    .map(([key, a]) => {
      const { today, week } = aggregate(byKey.get(key) ?? [])
      return { name: label(a), limits: a.limits, limitsAsOf: a.limitsAsOf, today, week }
    })

  const unknown = byKey.get(null)
  const earlier = unknown ? aggregate(unknown) : null
  return {
    ...aggregate(byKey.get(active) ?? []),
    account: label(current),
    others: others.length ? others : undefined,
    earlier: earlier && JSON.stringify(earlier.week) !== JSON.stringify(emptyTotals()) ? { today: earlier.today, week: earlier.week } : undefined
  }
}

const publicId = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 12)

export function listAccounts(): ToolAccounts[] {
  return TOOLS.map((toolId) => {
    const t = state(toolId)
    const active = t.switches.at(-1)?.key
    const accounts: AccountInfo[] = Object.entries(t.accounts)
      .sort(([, a], [, b]) => a.firstSeen - b.firstSeen)
      .map(([key, a]) => ({ id: publicId(key), name: a.name, email: a.email, plan: a.plan, active: key === active, hidden: Boolean(a.hidden) }))
    return { toolId, accounts }
  })
}

function find(tool: unknown, id: unknown): Account | null {
  if (!TOOLS.includes(tool as AccountToolId)) return null
  const entry = Object.entries(state(tool as AccountToolId).accounts).find(([key]) => publicId(key) === id)
  return entry?.[1] ?? null
}

export function renameAccount(tool: unknown, id: unknown, name: unknown) {
  const account = find(tool, id)
  if (!account || typeof name !== 'string') return false
  account.name = name.trim().slice(0, 40) || null
  save()
  return true
}

export function hideAccount(tool: unknown, id: unknown, hidden: unknown) {
  const account = find(tool, id)
  if (!account || typeof hidden !== 'boolean') return false
  account.hidden = hidden
  save()
  return true
}
