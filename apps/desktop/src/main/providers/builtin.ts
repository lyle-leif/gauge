import { homedir } from 'node:os'
import { join } from 'node:path'
import { collectAntigravity, seedAntigravity } from '../collectors/antigravity'
import { claudeLogDir, collectClaude } from '../collectors/claude'
import { codexLogDirs, collectCodex } from '../collectors/codex'
import type { Provider } from './types'
import { exists } from './util'

export const claude: Provider = {
  id: 'claude',
  name: 'Claude Code',
  kind: 'builtin',
  autoEnable: true,
  timeoutMs: 180000,
  settings: [
    {
      key: 'keepFresh',
      label: 'Keep limits live',
      options: [
        { value: '', label: 'On: renew the login when it runs out' },
        { value: 'off', label: 'Off' }
      ],
      help: 'Claude Code’s login on this PC lasts about 8 hours. When it is about to run out, Gauge sends Claude Code a one-word message on Haiku so it renews its own login.'
    }
  ],
  detect: () => exists(claudeLogDir),
  collect: ({ settings }) => collectClaude(settings.keepFresh !== 'off')
}

export const codex: Provider = {
  id: 'codex',
  name: 'Codex',
  kind: 'builtin',
  autoEnable: true,
  timeoutMs: 180000,
  detect: () => exists(codexLogDirs[0]),
  collect: () => collectCodex()
}

export const antigravity: Provider = {
  id: 'antigravity',
  name: 'Antigravity',
  kind: 'builtin',
  autoEnable: true,
  detect: () => exists(join(homedir(), '.gemini', 'antigravity')),
  collect: ({ previous }) => {
    seedAntigravity(previous)
    return collectAntigravity()
  }
}
