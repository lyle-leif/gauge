import type { Snapshot, ToolSnapshot, ToolStatus } from '@gauge/shared'
import type { Provider } from './providers/types'
import { SetupNeeded } from './providers/types'
import { card } from './providers/util'

export interface ProviderRun {
  detected: boolean
  enabled: boolean
  status: ToolStatus | 'off'
  note: string | null
}

export interface CollectEnv {
  providers: Provider[]
  isEnabled(provider: Provider, detected: boolean): boolean
  settingsFor(provider: Provider): Record<string, string>
}

const TIMEOUT_MS = 15000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`took longer than ${ms / 1000}s`)), ms)))
  ]).finally(() => clearTimeout(timer))
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 140)

async function runOne(provider: Provider, env: CollectEnv, previous: ToolSnapshot | undefined): Promise<ToolSnapshot> {
  try {
    const result = await withTimeout(provider.collect({ settings: env.settingsFor(provider), previous }), provider.timeoutMs ?? TIMEOUT_MS)
    return { ...result, id: provider.id, status: result.status ?? 'ok' }
  } catch (error) {
    if (error instanceof SetupNeeded) return card({ id: provider.id, name: provider.name, status: 'needs-setup', note: error.message })
    // keep the last good numbers, marked as stale
    const base = previous ?? card({ id: provider.id, name: provider.name })
    return { ...base, status: 'error', note: `Error: ${message(error)}` }
  }
}

/** With `only`, just those providers run; the rest keep their cards from `previous`. */
export async function collect(
  previous: Snapshot | null,
  env: CollectEnv,
  only?: string[]
): Promise<{ snapshot: Snapshot; runs: Record<string, ProviderRun>; started: Record<string, number> }> {
  const runs: Record<string, ProviderRun> = {}
  /** when each provider began reading, so an older result never replaces a newer one */
  const started: Record<string, number> = {}
  const results = await Promise.all(
    env.providers.map(async (provider) => {
      if (only && !only.includes(provider.id)) return previous?.tools.find((t) => t.id === provider.id) ?? null
      started[provider.id] = Date.now()
      const detected = await provider.detect().catch(() => false)
      const enabled = env.isEnabled(provider, detected)
      if (!enabled) {
        runs[provider.id] = { detected, enabled, status: detected ? 'off' : 'not-found', note: null }
        return null
      }
      const tool = await runOne(provider, env, previous?.tools.find((t) => t.id === provider.id))
      runs[provider.id] = { detected, enabled, status: tool.status ?? 'ok', note: tool.note }
      return tool
    })
  )
  return { snapshot: { version: 1, generatedAt: Date.now(), tools: results.filter((t): t is ToolSnapshot => t !== null) }, runs, started }
}
