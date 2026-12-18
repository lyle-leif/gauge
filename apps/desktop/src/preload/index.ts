import { contextBridge, ipcRenderer } from 'electron'
import type { Snapshot } from '@gauge/shared'
import type { ToolAccounts } from '../main/account-types'
import type { ProviderInfo } from '../main/providers/types'
import type { PhoneInfo } from '../main/sync'

function on<T>(channel: string, listener: (value: T) => void) {
  const handler = (_e: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => void ipcRenderer.removeListener(channel, handler)
}

const api = {
  getSnapshot: (): Promise<Snapshot | null> => ipcRenderer.invoke('get-snapshot'),
  onSnapshot: (listener: (s: Snapshot) => void) => on('snapshot', listener),
  onLook: (listener: (look: { x: number; y: number; flip: boolean }) => void) => on('look', listener),
  onFade: (listener: (opacity: number) => void) => on('fade', listener),
  onShowView: (listener: (view: 'phone' | 'providers') => void) => on('show-view', listener),
  listProviders: (): Promise<ProviderInfo[]> => ipcRenderer.invoke('list-providers'),
  setProviderEnabled: (id: string, enabled: boolean): Promise<ProviderInfo[]> => ipcRenderer.invoke('set-provider-enabled', id, enabled),
  setProviderSetting: (id: string, key: string, value: string): Promise<ProviderInfo[]> => ipcRenderer.invoke('set-provider-setting', id, key, value),
  listAccounts: (): Promise<ToolAccounts[]> => ipcRenderer.invoke('list-accounts'),
  renameAccount: (toolId: string, id: string, name: string): Promise<ToolAccounts[]> => ipcRenderer.invoke('rename-account', toolId, id, name),
  hideAccount: (toolId: string, id: string, hidden: boolean): Promise<ToolAccounts[]> => ipcRenderer.invoke('hide-account', toolId, id, hidden),
  openAddonsFolder: () => ipcRenderer.invoke('open-addons-folder'),
  refresh: (): Promise<void> => ipcRenderer.invoke('refresh'),
  phoneInfo: (): Promise<PhoneInfo> => ipcRenderer.invoke('phone-info'),
  setWebUrl: (url: string): Promise<boolean> => ipcRenderer.invoke('set-web-url', url),
  revokePhone: (): Promise<void> => ipcRenderer.invoke('revoke-phone'),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragMove: () => ipcRenderer.send('drag-move'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  closePanel: () => ipcRenderer.send('close-panel')
}

export type GaugeApi = typeof api

contextBridge.exposeInMainWorld('gauge', api)
