import { app, utilityProcess } from 'electron'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTool } from '@gauge/shared/validate'
import { getConfig, providerState, setConfig } from './store'
import type { Provider, SettingField } from './providers/types'
import { SetupNeeded } from './providers/types'
import { exampleAddon } from './example-addon'

export const addonsDir = () => join(app.getPath('userData'), 'providers')

const TIMEOUT_MS = 15000

/** Runs one job in a fresh utility process and kills it afterwards, or after 15 seconds. */
function runHost(op: 'describe' | 'collect', file: string, ctx?: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'addon-host.js'), [], { serviceName: 'Gauge add-on', stdio: 'ignore' })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.kill()
      fn()
    }
    const timer = setTimeout(() => finish(() => reject(new Error(`took longer than ${TIMEOUT_MS / 1000}s and was stopped`))), TIMEOUT_MS)
    child.on('message', (reply: { ok: boolean; value?: unknown; error?: string }) =>
      finish(() => (reply.ok ? resolve(reply.value) : reject(new Error(reply.error ?? 'failed'))))
    )
    child.on('exit', () => finish(() => reject(new Error('stopped unexpectedly'))))
    child.postMessage({ op, file, ctx })
  })
}

/** Writes a commented example the first time, so there is something to copy. */
export function ensureAddonsDir() {
  mkdirSync(addonsDir(), { recursive: true })
  if (getConfig().exampleAddonWritten) return
  const example = join(addonsDir(), 'example-provider.mjs')
  if (!existsSync(example)) writeFileSync(example, exampleAddon)
  setConfig({ exampleAddonWritten: true })
}

const idFor = (fileName: string) =>
  `x-${fileName.replace(/\.m?js$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'addon'}`

interface Description { mtime: number; name: string; settings: SettingField[] }
const descriptions = new Map<string, Description>()

/** Reads name and settings by running the file, which only happens once it is switched on. */
async function describe(file: string, mtime: number): Promise<Description> {
  const known = descriptions.get(file)
  if (known && known.mtime === mtime) return known
  const raw = (await runHost('describe', file)) as { name?: unknown; settings?: unknown }
  const settings = Array.isArray(raw.settings)
    ? raw.settings
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof s.key === 'string' && typeof s.label === 'string')
        .slice(0, 8)
        .map((s) => ({
          key: String(s.key).slice(0, 40),
          label: String(s.label).slice(0, 60),
          secret: s.secret === true,
          placeholder: typeof s.placeholder === 'string' ? s.placeholder.slice(0, 60) : undefined,
          help: typeof s.help === 'string' ? s.help.slice(0, 160) : undefined
        }))
    : []
  const description = { mtime, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : '', settings }
  descriptions.set(file, description)
  return description
}

export async function addonProviders(): Promise<Provider[]> {
  let names: string[]
  try {
    names = readdirSync(addonsDir()).filter((n) => /\.m?js$/i.test(n))
  } catch {
    return []
  }
  const seen = new Set<string>()
  const providers: Provider[] = []
  for (const fileName of names.sort()) {
    const id = idFor(fileName)
    if (seen.has(id)) continue
    seen.add(id)
    const file = join(addonsDir(), fileName)
    const mtime = statSync(file).mtimeMs
    let name = fileName
    let settings: SettingField[] = []
    // a file that is off is never run, not even to read its name
    if (providerState(id).enabled) {
      try {
        const d = await describe(file, mtime)
        name = d.name || fileName
        settings = d.settings
      } catch {
        // collect() reports the error on the card
      }
    }
    providers.push({
      id,
      name,
      kind: 'addon',
      autoEnable: false,
      file: fileName,
      settings,
      // reported as present without running it; files that are off must never run
      detect: async () => true,
      async collect({ settings: values, previous }) {
        const output = await runHost('collect', file, { settings: values, previous })
        const result = parseTool({ id, name, limits: [], plan: null, note: null, limitsAsOf: null, hasTokenData: false, ...(output as object) })
        if (!result) throw new Error('returned data in the wrong shape (see example-provider.mjs)')
        if (result.status === 'needs-setup') throw new SetupNeeded(result.note ?? 'Needs setup.')
        return { ...result, id, limitsAsOf: result.limitsAsOf ?? (result.limits.length ? Date.now() : null) }
      }
    })
  }
  return providers
}
