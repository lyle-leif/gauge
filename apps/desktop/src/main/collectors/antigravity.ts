import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LimitWindow, ToolSnapshot } from '@gauge/shared'
import { accountView, observe, saveLimits, storedLimits } from '../accounts'
import { antigravityIdentity } from '../identity'

const daemonDir = join(homedir(), '.gemini', 'antigravity', 'daemon')

let limits: LimitWindow[] = []
let limitsAsOf: number | null = null

/** Restores the last known quota so it still shows after a restart with Antigravity closed. */
export function seedAntigravity(previous: ToolSnapshot | undefined) {
  if (!previous || limitsAsOf) return
  limits = previous.limits
  limitsAsOf = previous.limitsAsOf
}

interface Hub { pid: number; httpPort: number; csrfToken: string }

/** The running language server writes hub_<port>.json files; only ones whose process is alive are tried. */
async function liveHubs(): Promise<Hub[]> {
  const names = await readdir(daemonDir).catch(() => [] as string[])
  const found: { hub: Hub; mtime: number }[] = []
  for (const name of names) {
    if (!/^hub_\d+\.json$/.test(name)) continue
    try {
      const path = join(daemonDir, name)
      const hub = JSON.parse(await readFile(path, 'utf8')) as Hub
      process.kill(hub.pid, 0) // signal 0 only checks that the process exists
      found.push({ hub, mtime: (await stat(path)).mtimeMs })
    } catch {
      // stale file
    }
  }
  return found.sort((a, b) => b.mtime - a.mtime).slice(0, 3).map((f) => f.hub)
}

interface Bucket { window?: string; remainingFraction?: number; resetTime?: string; disabled?: boolean }
interface QuotaResponse { response?: { groups?: { displayName?: string; buckets?: Bucket[] }[] } }

const windowName = (w = 'quota') => (w === 'weekly' ? 'Weekly' : w === '5h' ? '5-hour' : w)

async function call(hub: Hub, method: string): Promise<unknown> {
  try {
    const res = await fetch(`http://127.0.0.1:${hub.httpPort}/exa.language_server_pb.LanguageServerService/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-codeium-csrf-token': hub.csrfToken },
      body: '{}',
      signal: AbortSignal.timeout(5000)
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

async function queryQuota(hub: Hub): Promise<LimitWindow[] | null> {
  const body = (await call(hub, 'RetrieveUserQuotaSummary')) as QuotaResponse | null
  if (!body) return null
  try {
    return (body.response?.groups ?? []).flatMap((group) =>
      (group.buckets ?? [])
        .filter((b) => !b.disabled)
        .map((b) => ({
          label: `${(group.displayName ?? 'Models').replace(/ Models$/i, '')} · ${windowName(b.window)}`,
          // protobuf JSON drops zero values, so a missing fraction means nothing is left
          usedPercent: (1 - (b.remainingFraction ?? 0)) * 100,
          resetsAt: b.resetTime ? Date.parse(b.resetTime) : null
        }))
    )
  } catch {
    return null
  }
}

export async function collectAntigravity(): Promise<ToolSnapshot> {
  let live = false
  let account: string | null = null
  for (const hub of await liveHubs()) {
    const result = await queryQuota(hub)
    if (result) {
      // ask the same server who the quota belongs to
      const identity = antigravityIdentity(await call(hub, 'GetUserStatus'))
      account = identity ? observe('antigravity', identity) : null
      limits = result
      limitsAsOf = Date.now()
      if (account) saveLimits('antigravity', account, limits, limitsAsOf)
      live = true
      break
    }
  }
  let plan: string | null = null
  // A live quota whose owner is unknown must not carry the last account's name. Closed, the last one stands.
  if (!live) account = observe('antigravity', null)
  if (account) {
    const stored = storedLimits('antigravity', account)
    plan = stored.plan
    if (!live) ({ limits, limitsAsOf } = stored)
  }
  return {
    id: 'antigravity',
    name: 'Antigravity',
    plan,
    note: live
      ? account
        ? null
        : 'Could not tell which account is signed in.'
      : limitsAsOf ? 'Antigravity is not running. Showing the last reading.' : 'Open Antigravity to see its quota.',
    limits,
    limitsAsOf,
    hasTokenData: false,
    ...accountView('antigravity', account, [])
  }
}
