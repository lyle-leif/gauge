import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LimitWindow, ToolSnapshot } from '@gauge/shared'
import { accountView, observe, saveLimits, storedLimits } from '../accounts'
import { claudeIdentity } from '../identity'
import { claudeRecords } from '../logs'
import { periods } from '../usage'

const home = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
export const claudeLogDir = join(home, 'projects')

const WINDOWS: Record<string, string> = {
  five_hour: '5-hour',
  seven_day: 'Weekly',
  seven_day_opus: 'Weekly · Opus',
  seven_day_sonnet: 'Weekly · Sonnet'
}

let limits: LimitWindow[] = []
let limitsAsOf: number | null = null
let plan: string | null = null
let note: string | null = null
let nextFetch = 0
let lastFetchAt = 0
/** set when the server answered "too many requests": activity and Refresh must not shorten this wait */
let backoffUntil = 0
/** "too many requests" answers in a row; each one doubles the wait */
let strikes = 0

/** How long to wait after a 429: what the server asks for, but at least 5, 10, 20, then 30 minutes. */
function backoffFor(res: Response) {
  const header = res.headers.get('retry-after')
  const seconds = header === null ? NaN : Number(header)
  const asked = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - Date.now() : 0
  strikes++
  return Math.max(Number.isFinite(asked) ? asked : 0, Math.min(30, 5 * 2 ** (strikes - 1)) * 60000)
}
/** the account the values above belong to */
let owner: string | null = null

const credentialsFile = join(home, '.credentials.json')
const readLogin = () => readFile(credentialsFile, 'utf8').then((text) => JSON.parse(text).claudeAiOauth, () => undefined)

/** set by the app so the card updates as soon as the login is renewed */
export let onRenewed: (() => void) | undefined
export const whenRenewed = (fn: () => void) => {
  onRenewed = fn
}

let renewing = false
let nextRenew = 0
let keepFresh = true
/**
 * Start renewing this long before the login runs out, so the card never shows it expired.
 * Claude Code only renews a login that has about 5 minutes or less left, so an earlier run would not renew it.
 */
const RENEW_BEFORE = 4 * 60000

/**
 * Claude Code's saved login lasts about 8 hours and only Claude Code renews it, the next time it runs.
 * So when it is about to run out, Gauge runs Claude Code once with a one-word message on its cheapest model.
 * Claude Code renews its own login; Gauge never touches the login itself, which could sign Claude Code out.
 */
function renewLogin(expiresAt: number) {
  if (renewing || Date.now() < nextRenew || !keepFresh) return
  renewing = true
  // at most one try every 15 minutes, so an offline PC does not keep trying
  nextRenew = Date.now() + 15 * 60000
  const installed = join(homedir(), '.local', 'bin', 'claude.exe')
  execFile(
    existsSync(installed) ? installed : 'claude',
    // not saved as a session, so it never shows in Claude Code's history or in Gauge's totals
    ['-p', 'ok', '--model', 'haiku', '--no-session-persistence'],
    { cwd: tmpdir(), timeout: 120000, windowsHide: true },
    async (error) => {
      // Claude Code ran fine but did not need to renew yet: try again as soon as the login runs out
      const login = error ? undefined : await readLogin()
      if (login?.expiresAt === expiresAt && expiresAt > Date.now()) nextRenew = Math.min(nextRenew, expiresAt)
      renewing = false
      // read the renewed login straight away
      nextFetch = backoffUntil
      onRenewed?.()
    }
  )
}

/** Uses the login Claude Code already stored. Read only: never refreshes it, which would rotate Claude Code's token. */
async function fetchLimits(
  oauth: { accessToken?: string; refreshToken?: string; expiresAt?: number; subscriptionType?: string } | undefined,
  account: string | null
) {
  if (Date.now() < nextFetch) return
  lastFetchAt = Date.now()
  nextFetch = lastFetchAt + 3 * 60000
  try {
    plan = oauth?.subscriptionType ?? null
    if (!oauth?.accessToken) {
      note = 'Sign in to Claude Code to see limits.'
      return
    }
    // only a login Claude Code can renew; without its renewal key, the user has to sign in again
    const renewable = keepFresh && Boolean(oauth.refreshToken)
    if (oauth.expiresAt && oauth.expiresAt < Date.now()) {
      if (renewable) {
        // collectClaude has already started a renewal if one was due
        const minutes = Math.max(1, Math.ceil((nextRenew - Date.now()) / 60000))
        note = renewing
          ? 'Renewing the Claude Code login…'
          : `Could not renew the Claude Code login. Gauge tries again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
        // check again soon instead of in 3 minutes
        nextFetch = Date.now() + 20000
      } else note = 'Login expired. Use Claude Code once to renew it.'
      return
    }
    const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(10000)
    })
    if (res.status === 429) {
      nextFetch = backoffUntil = Date.now() + backoffFor(res)
      const minutes = Math.max(1, Math.round((backoffUntil - Date.now()) / 60000))
      note = `Anthropic asked Gauge to slow down. Limits update again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`
      return
    }
    if (!res.ok) {
      note = `Could not read limits (HTTP ${res.status}).`
      return
    }
    strikes = 0
    const body = (await res.json()) as Record<string, { utilization?: number | null; resets_at?: string | null } | null>
    limits = Object.entries(WINDOWS).flatMap(([key, label]) => {
      const w = body[key]
      if (typeof w?.utilization !== 'number') return []
      return [{ label, usedPercent: w.utilization, resetsAt: w.resets_at ? Date.parse(w.resets_at) : null }]
    })
    limitsAsOf = Date.now()
    note = null
    if (account) saveLimits('claude', account, limits, limitsAsOf)
  } catch {
    note = 'Could not read limits (offline or not signed in).'
    // Wi-Fi often comes up after Gauge does: try again sooner than usual
    nextFetch = Math.max(backoffUntil, Date.now() + 60000)
  }
}

/** Refresh reads the limits straight away, unless Anthropic asked us to wait: asking anyway makes the wait longer. */
export const refreshClaudeNow = () => {
  nextFetch = backoffUntil
}

/**
 * Claude Code is being used: read the limits again after 1 minute instead of 3, so they follow along.
 * Returns how long until a read is allowed, or null while the server asked us to back off.
 */
export function claudeActive(): number | null {
  // after a recent 429, stay at the slower pace until a read succeeds again
  if (Date.now() < backoffUntil || strikes > 0) return null
  nextFetch = Math.min(nextFetch, lastFetchAt + 60000)
  return Math.max(0, nextFetch - Date.now())
}

export async function collectClaude(renew = true): Promise<ToolSnapshot> {
  keepFresh = renew
  const records = await claudeRecords(periods().week, claudeLogDir)

  const oauth = await readLogin()
  const account = observe('claude', await claudeIdentity(oauth, credentialsFile))
  if (account !== owner) {
    // never show one account's limits under another: start from what was last seen for this one
    owner = account
    ;({ limits, limitsAsOf } = account ? storedLimits('claude', account) : { limits: [], limitsAsOf: null })
    plan = null
    note = null
    nextFetch = backoffUntil
    // a different login: it may need renewing straight away
    nextRenew = 0
  }
  // checked on every run, not only when limits are read, so the short window before it runs out is not missed
  if (keepFresh && oauth?.refreshToken && oauth.expiresAt && oauth.expiresAt - Date.now() < RENEW_BEFORE) renewLogin(oauth.expiresAt)
  await fetchLimits(oauth, account)
  return { id: 'claude', name: 'Claude Code', plan, note, limits, limitsAsOf, hasTokenData: true, ...accountView('claude', account, records) }
}
