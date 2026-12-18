import type { ToolSnapshot } from '@gauge/shared'

export interface SettingField {
  key: string
  label: string
  /** stored encrypted, never sent back to the screen */
  secret?: boolean
  placeholder?: string
  help?: string
  options?: { value: string; label: string }[]
}

export interface CollectContext {
  settings: Record<string, string>
  previous?: ToolSnapshot
}

export interface Provider {
  id: string
  name: string
  kind: 'builtin' | 'addon'
  /** on by default when detected; otherwise off until switched on */
  autoEnable: boolean
  /** add-on file, shown on the Providers screen */
  file?: string
  settings?: SettingField[]
  /** how long one collect may take; the first pass over large logs can be slow */
  timeoutMs?: number
  detect(): Promise<boolean>
  collect(ctx: CollectContext): Promise<ToolSnapshot>
}

/** What the Providers screen gets. Secret values never leave the main process: only `saved`. */
export interface ProviderInfo {
  id: string
  name: string
  kind: 'builtin' | 'addon'
  file?: string
  enabled: boolean
  detected: boolean
  status: 'ok' | 'not-found' | 'needs-setup' | 'error' | 'off'
  note: string | null
  settings: (Omit<SettingField, 'secret'> & { secret: boolean; value?: string; saved?: boolean })[]
}

/** Thrown by a provider to say what the user must do; shown on its card. */
export class SetupNeeded extends Error {}
