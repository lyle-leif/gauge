import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LimitWindow, ToolSnapshot } from '@gauge/shared'
import { accountAt, accountView, observe, saveLimits, storedLimits } from '../accounts'
import { codexIdentity } from '../identity'
import { codexRecords } from '../logs'
import { periods } from '../usage'

const home = process.env.CODEX_HOME ?? join(homedir(), '.codex')
export const codexLogDirs = [join(home, 'sessions'), join(home, 'archived_sessions')]

export async function collectCodex(): Promise<ToolSnapshot> {
  const { records: all, readings } = await codexRecords(periods().week, codexLogDirs)

  const identity = await codexIdentity(home)
  const account = observe('codex', identity)

  let limits: LimitWindow[]
  let limitsAsOf: number | null
  let plan: string | null
  if (account) {
    // only each account's newest reading matters; saving every one wrote the file dozens of times on the first pass
    const newest = new Map<string, (typeof readings)[number]>()
    for (const r of readings) {
      const key = accountAt('codex', r.ts)
      if (key) newest.set(key, r)
    }
    for (const [key, r] of newest) saveLimits('codex', key, r.limits, r.ts)
    ;({ limits, limitsAsOf, plan } = storedLimits('codex', account))
    plan = identity?.plan ?? plan
  } else {
    // nobody to attribute to: the newest reading wins
    const latest = readings.at(-1)
    limits = latest?.limits ?? []
    limitsAsOf = latest?.ts ?? null
    plan = latest?.plan ?? null
  }

  return {
    id: 'codex',
    name: 'Codex',
    plan,
    note: limitsAsOf
      ? null
      : account === 'api-key'
        ? 'API key use has no plan limits.'
        : account
          ? 'No reading yet for this account. Send a message in Codex.'
          : 'Use Codex once this week to see limits.',
    limits,
    limitsAsOf,
    hasTokenData: true,
    ...accountView('codex', account, all)
  }
}
