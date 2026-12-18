import { app, ipcMain, powerMonitor, shell } from 'electron'
import { watch } from 'node:fs'
import { join } from 'node:path'
import type { Snapshot } from '@gauge/shared'
import { hideAccount, initAccounts, listAccounts, renameAccount } from './accounts'
import { addonProviders, addonsDir, ensureAddonsDir } from './addons'
import { collect, type CollectEnv, type ProviderRun } from './collect'
import { claudeLogDir, refreshClaudeNow, whenRenewed } from './collectors/claude'
import { codexLogDirs } from './collectors/codex'
import { builtins } from './providers'
import type { Provider, ProviderInfo } from './providers/types'
import { getConfig, loadSnapshot, providerSettings, providerState, saveSnapshot, setProviderEnabled, setProviderSetting } from './store'
import { phoneInfo, push, revoke, setWebUrl } from './sync'
import { createTray, updateTrayMenu } from './tray'
import { createWindows, dragEnd, dragMove, dragStart, hidePanel, markQuitting, mascot, panel, showPanel } from './windows'

let snapshot: Snapshot | null = null
let runs: Record<string, ProviderRun> = {}
let providers: Provider[] = builtins
let running: Promise<void> | null = null
let queued: Promise<void> | null = null
let timer: NodeJS.Timeout

const env: CollectEnv = {
  get providers() {
    return providers
  },
  isEnabled: (provider, detected) => providerState(provider.id).enabled ?? (provider.autoEnable && detected),
  settingsFor: (provider) => providerSettings(provider.id)
}

function publish(next: Snapshot) {
  snapshot = next
  saveSnapshot(next)
  for (const win of [mascot, panel]) if (!win.isDestroyed()) win.webContents.send('snapshot', next)
  void push(next)
}

/** Puts freshly collected cards into the newest snapshot, so runs that overlap never undo each other's newer cards. */
function merge(result: Awaited<ReturnType<typeof collect>>, only?: string[]) {
  const fresh = new Map(result.snapshot.tools.filter((t) => !only || only.includes(t.id)).map((t) => [t.id, t]))
  const order = result.snapshot.tools.map((t) => t.id)
  const current = new Map((snapshot?.tools ?? []).map((t) => [t.id, t]))
  for (const [id, t] of fresh) current.set(id, t)
  if (!only) for (const id of current.keys()) if (!order.includes(id)) current.delete(id)
  const tools = [...current.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  runs = only ? { ...runs, ...result.runs } : result.runs
  publish({ ...result.snapshot, tools })
}

async function runOnce() {
  try {
    providers = [...builtins, ...(await addonProviders())]
    merge(await collect(snapshot, env))
  } catch (error) {
    console.error('refresh failed', error)
  }
}

/** Live token counts: reruns only the tools whose logs just changed. */
const liveRunning = new Map<string, Promise<void>>()
const liveAgain = new Set<string>()
function refreshTool(id: string) {
  if (liveRunning.has(id)) {
    liveAgain.add(id)
    return
  }
  const run = collect(snapshot, env, [id])
    .then((result) => merge(result, [id]))
    .catch((error) => console.error('live refresh failed', error))
    .finally(() => {
      liveRunning.delete(id)
      if (liveAgain.delete(id)) refreshTool(id)
    })
  liveRunning.set(id, run)
}

/** Resolves after a run that started after this call, so callers see their own changes. */
function refresh(): Promise<void> {
  if (!running) {
    running = runOnce().finally(() => (running = null))
    return running
  }
  // one queued run serves every change made while the current one is busy
  queued ??= running.then(() => {
    queued = null
    return refresh()
  })
  return queued
}

function restartTimer() {
  clearInterval(timer)
  timer = setInterval(() => void refresh(), getConfig().intervalSec * 1000)
}

const LIVE_MS = 1000
const waits = new Map<string, NodeJS.Timeout>()
/** Runs `job` at most once a second while changes keep coming, and within a second of the last one. */
function soon(key: string, job: () => void, ms = LIVE_MS) {
  if (waits.has(key)) return
  waits.set(
    key,
    setTimeout(() => {
      waits.delete(key)
      job()
    }, ms)
  )
}

/** New log lines show up within about a second, without waiting for the timer. */
function watchLogs() {
  const targets: [string, () => void][] = [
    [claudeLogDir, () => soon('claude', () => refreshTool('claude'))],
    ...codexLogDirs.map((dir): [string, () => void] => [dir, () => soon('codex', () => refreshTool('codex'))]),
    [addonsDir(), () => soon('addons', () => void refresh(), 10000)]
  ]
  for (const [dir, onChange] of targets) {
    try {
      watch(dir, { recursive: true }, (_event, name) => {
        // only log files count: Claude Code also keeps other files in these folders
        if (dir === addonsDir() || !name || String(name).endsWith('.jsonl')) onChange()
      })
    } catch {
      // the tool has no logs yet; the timer still covers it
    }
  }
}

const manualRefresh = () => {
  refreshClaudeNow()
  return refresh()
}

function listProviders(): ProviderInfo[] {
  return providers.map((p) => {
    const state = providerState(p.id)
    const run = runs[p.id] ?? { detected: false, enabled: false, status: 'off' as const, note: null }
    return {
      id: p.id,
      name: p.name,
      kind: p.kind,
      file: p.file,
      enabled: run.enabled,
      detected: run.detected,
      status: run.status,
      note: run.note,
      settings: (p.settings ?? []).map((s) =>
        s.secret ? { ...s, secret: true, saved: Boolean(state.secrets?.[s.key]) } : { ...s, secret: false, value: state.settings?.[s.key] ?? '' }
      )
    }
  })
}

function setSetting(id: unknown, key: unknown, value: unknown) {
  const provider = providers.find((p) => p.id === id)
  const field = provider?.settings?.find((s) => s.key === key)
  if (!provider || !field || typeof value !== 'string' || value.length > 500) return false
  if (field.options && value && !field.options.some((o) => o.value === value)) return false
  setProviderSetting(provider.id, field.key, value.trim(), Boolean(field.secret))
  // the tray mirrors Claude Code's renewal switch
  updateTrayMenu()
  return true
}

function pairPhone() {
  showPanel()
  panel.webContents.send('show-view', 'phone')
}

function openProviders() {
  showPanel()
  panel.webContents.send('show-view', 'providers')
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => showPanel())
  // the widget lives in the tray; closing a window must not quit it
  app.on('window-all-closed', () => {})
  app.on('before-quit', markQuitting)

  void app.whenReady().then(() => {
    snapshot = loadSnapshot()
    initAccounts(join(app.getPath('userData'), 'accounts.json'))
    ensureAddonsDir()

    ipcMain.handle('get-snapshot', () => snapshot)
    ipcMain.handle('refresh', manualRefresh)
    ipcMain.handle('phone-info', () => phoneInfo())
    ipcMain.handle('set-web-url', (_e, url: string) => {
      const ok = setWebUrl(String(url))
      if (ok && snapshot) void phoneInfo().then(() => push(snapshot!))
      return ok
    })
    ipcMain.handle('revoke-phone', () => revoke())
    ipcMain.handle('list-providers', async () => {
      if (!Object.keys(runs).length) await refresh()
      return listProviders()
    })
    ipcMain.handle('set-provider-enabled', async (_e, id: unknown, enabled: unknown) => {
      if (!providers.some((p) => p.id === id) || typeof enabled !== 'boolean') return listProviders()
      setProviderEnabled(id as string, enabled)
      await refresh()
      return listProviders()
    })
    ipcMain.handle('set-provider-setting', async (_e, id: unknown, key: unknown, value: unknown) => {
      if (setSetting(id, key, value)) await refresh()
      return listProviders()
    })
    ipcMain.handle('list-accounts', async () => {
      if (!Object.keys(runs).length) await refresh()
      return listAccounts()
    })
    ipcMain.handle('rename-account', async (_e, tool: unknown, id: unknown, name: unknown) => {
      if (renameAccount(tool, id, name)) await refresh()
      return listAccounts()
    })
    ipcMain.handle('hide-account', async (_e, tool: unknown, id: unknown, hidden: unknown) => {
      if (hideAccount(tool, id, hidden)) await refresh()
      return listAccounts()
    })
    ipcMain.handle('open-addons-folder', () => shell.openPath(addonsDir()))
    ipcMain.on('drag-start', dragStart)
    ipcMain.on('drag-move', dragMove)
    ipcMain.on('drag-end', dragEnd)
    ipcMain.on('close-panel', hidePanel)

    createWindows()
    createTray({ refresh: () => void manualRefresh(), pairPhone, openProviders, openAddonsFolder: () => void shell.openPath(addonsDir()), restartTimer })
    void refresh()
    restartTimer()
    watchLogs()
    whenRenewed(() => refreshTool('claude'))
    // timers are late after sleep; catch up straight away
    powerMonitor.on('resume', () => void refresh())
  })
}
