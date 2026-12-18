import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Provider } from './types'
import { card, exists, getJson } from './util'

// Local models have no limits, so this is a status card.

interface Model { name: string; size?: number; size_vram?: number }

const gb = (bytes = 0) => `${(bytes / 1e9).toFixed(1)} GB`

export const ollama: Provider = {
  id: 'ollama',
  name: 'Ollama',
  kind: 'builtin',
  autoEnable: true,
  settings: [{ key: 'host', label: 'Server address', placeholder: 'http://127.0.0.1:11434' }],
  detect: () => exists(join(homedir(), '.ollama')),
  async collect({ settings }) {
    const host = (settings.host || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '')
    const base = /^https?:\/\//.test(host) ? host : `http://${host}`
    let installed: Model[]
    let loaded: Model[]
    try {
      ;[installed, loaded] = await Promise.all([
        getJson<{ models: Model[] }>(`${base}/api/tags`, {}, 10000).then((r) => r.models ?? []),
        getJson<{ models: Model[] }>(`${base}/api/ps`, {}, 10000).then((r) => r.models ?? [])
      ])
    } catch {
      return card({ id: 'ollama', name: 'Ollama', note: 'Not running.' })
    }
    return card({
      id: 'ollama',
      name: 'Ollama',
      note: loaded.length ? null : 'Running, no model loaded.',
      items: [
        { label: 'Installed models', value: String(installed.length) },
        ...loaded.map((m) => ({ label: `Loaded: ${m.name}`, value: `${gb(m.size_vram)} VRAM` }))
      ]
    })
  }
}
