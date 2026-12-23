import { Menu, Tray, app, nativeImage } from 'electron'
import trayIcon from '../../resources/tray.png?asset'
import { setStartsWithWindows, startsWithWindows } from './startup'
import { getConfig, setConfig, providerSettings, setProviderSetting } from './store'
import { showPanel, toggleMascot } from './windows'

let tray: Tray
let build = () => {}

/** Shows settings changed elsewhere, such as on the Providers screen. */
export const updateTrayMenu = () => build()

export function createTray(actions: {
  refresh: () => void
  pairPhone: () => void
  openProviders: () => void
  openAddonsFolder: () => void
  restartTimer: () => void
}) {
  tray = new Tray(nativeImage.createFromPath(trayIcon))
  tray.setToolTip('Gauge')
  tray.on('click', toggleMascot)

  build = () => {
    const config = getConfig()
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Show / hide chameleon', click: toggleMascot },
        { label: 'Open overview', click: showPanel },
        { label: 'Refresh now', click: actions.refresh },
        { label: 'Providers…', click: actions.openProviders },
        { label: 'Open add-ons folder', click: actions.openAddonsFolder },
        { label: 'Pair phone…', click: actions.pairPhone },
        { type: 'separator' },
        { label: 'Lock position', type: 'checkbox', checked: config.locked, click: (item) => setConfig({ locked: item.checked }) },
        {
          label: 'Renew Claude login automatically',
          type: 'checkbox',
          checked: providerSettings('claude').keepFresh !== 'off',
          // the same switch as Providers → Claude Code
          click: (item) => setProviderSetting('claude', 'keepFresh', item.checked ? '' : 'off', false)
        },
        { label: 'Camouflage when idle', type: 'checkbox', checked: config.camouflage, click: (item) => setConfig({ camouflage: item.checked }) },
        {
          label: 'Refresh every',
          submenu: [30, 60, 300].map((seconds) => ({
            label: seconds < 60 ? `${seconds} seconds` : `${seconds / 60} minute${seconds > 60 ? 's' : ''}`,
            type: 'radio' as const,
            checked: config.intervalSec === seconds,
            click: () => {
              setConfig({ intervalSec: seconds })
              actions.restartTimer()
            }
          }))
        },
        {
          label: 'Start with Windows',
          type: 'checkbox',
          enabled: app.isPackaged,
          checked: startsWithWindows(),
          click: (item) => setStartsWithWindows(item.checked)
        },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() }
      ])
    )
  }
  build()
}
