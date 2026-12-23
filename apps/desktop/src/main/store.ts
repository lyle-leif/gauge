import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Snapshot } from '@gauge/shared'

export interface ProviderState {
  /** unset means "on if detected" for auto-enabled providers */
  enabled?: boolean
  settings?: Record<string, string>
  /** encrypted with the Windows user's key */
  secrets?: Record<string, string>
}

export interface Config {
  position: { x: number; y: number } | null
  locked: boolean
  camouflage: boolean
  intervalSec: number
  webUrl: string
  /** device secret, encrypted with the Windows user's key */
  secret: string | null
  providers: Record<string, ProviderState>
  exampleAddonWritten: boolean
  /** "Start with Windows" was turned on once by default; after that it is the user's choice */
  startupSet: boolean
}

const defaults: Config = {
  position: null,
  locked: false,
  camouflage: true,
  intervalSec: 60,
  webUrl: '',
  secret: null,
  providers: {},
  exampleAddonWritten: false,
  startupSet: false
}

const file = (name: string) => join(app.getPath('userData'), name)

function read<T>(name: string): T | null {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as T
  } catch {
    return null
  }
}

function write(name: string, value: unknown) {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(file(name), JSON.stringify(value))
}

let config: Config | null = null

export const getConfig = (): Config => (config ??= { ...defaults, ...read<Partial<Config>>('config.json') })

export function setConfig(patch: Partial<Config>) {
  config = { ...getConfig(), ...patch }
  write('config.json', config)
}

export const loadSnapshot = () => read<Snapshot>('snapshot.json')
export const saveSnapshot = (s: Snapshot) => write('snapshot.json', s)

export function newSecret(): string {
  const secret = randomBytes(32).toString('base64url')
  setConfig({ secret: safeStorage.encryptString(secret).toString('base64') })
  return secret
}

const decrypt = (stored: string) => {
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

export function getSecret(): string | null {
  const stored = getConfig().secret
  return stored ? decrypt(stored) : null
}

export const providerState = (id: string): ProviderState => getConfig().providers[id] ?? {}

function setProviderState(id: string, patch: ProviderState) {
  setConfig({ providers: { ...getConfig().providers, [id]: { ...providerState(id), ...patch } } })
}

export const setProviderEnabled = (id: string, enabled: boolean) => setProviderState(id, { enabled })

/** An empty value clears the setting. */
export function setProviderSetting(id: string, key: string, value: string, secret: boolean) {
  const state = providerState(id)
  const settings = { ...state.settings }
  const secrets = { ...state.secrets }
  delete settings[key]
  delete secrets[key]
  if (value && secret) secrets[key] = safeStorage.encryptString(value).toString('base64')
  else if (value) settings[key] = value
  setProviderState(id, { settings, secrets })
}

/** Plain and decrypted values together, for the provider itself only. */
export function providerSettings(id: string): Record<string, string> {
  const state = providerState(id)
  const out: Record<string, string> = { ...state.settings }
  for (const [key, stored] of Object.entries(state.secrets ?? {})) {
    const value = decrypt(stored)
    if (value) out[key] = value
  }
  return out
}
