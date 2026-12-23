import { app } from 'electron'
import { getConfig, setConfig } from './store'

const BACKGROUND = '--background'
// Electron only finds the startup entry again when it is asked with the same arguments
const args = [BACKGROUND]

/** Started by Windows at sign-in rather than opened by the user: stay in the tray. */
export const startedInBackground = process.argv.includes(BACKGROUND)

export const startsWithWindows = () => app.getLoginItemSettings({ args }).executableWillLaunchAtLogin

export const setStartsWithWindows = (on: boolean) => app.setLoginItemSettings({ openAtLogin: on, enabled: on, args })

/** Turned on once, on the first run of the installed app, so the phone stays current. Turning it off later sticks. */
export function startWithWindowsByDefault() {
  if (!app.isPackaged || getConfig().startupSet) return
  setStartsWithWindows(true)
  setConfig({ startupSet: true })
}
