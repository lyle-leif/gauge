import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { getConfig, setConfig } from './store'

const MASCOT = 84
const PANEL = { width: 360, height: 580 }
const IDLE_MS = 3000
const FADED = 0.15

export let mascot: BrowserWindow
export let panel: BrowserWindow

let panelHiddenAt = 0
/** `right` is the overview's side, kept for the whole drag so it does not jump across mid-move */
let drag: { dx: number; dy: number; startX: number; startY: number; moved: boolean; right: boolean } | null = null
let activeAt = Date.now()
let passThrough = false
let quitting = false
let lastLook = { x: 0, y: 0, flip: false }
let placedAt = 0
let placeLater: NodeJS.Timeout | undefined

/** Lets the windows really close; until then, closing one only hides it. */
export const markQuitting = () => {
  quitting = true
}

function create(page: 'mascot' | 'panel', options: Electron.BrowserWindowConstructorOptions) {
  const win = new BrowserWindow({
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    ...options,
    webPreferences: { preload: join(__dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) void win.loadURL(`${dev}/${page}.html`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
  return win
}

/** Keeps a saved spot only while it is still on a connected screen. */
function startPosition() {
  const saved = getConfig().position
  const onScreen =
    saved &&
    screen.getAllDisplays().some(({ workArea: a }) => saved.x >= a.x - 20 && saved.y >= a.y - 20 && saved.x < a.x + a.width - 40 && saved.y < a.y + a.height - 40)
  if (saved && onScreen) return saved
  const { workArea } = screen.getPrimaryDisplay()
  return { x: workArea.x + workArea.width - MASCOT - 24, y: workArea.y + workArea.height - MASCOT - 24 }
}

/** With `hidden`, only the tray icon shows until the user opens Gauge. */
export function createWindows(hidden: boolean) {
  // startup takes seconds; count idle time from when the chameleon appears, not from when this file loaded
  activeAt = Date.now()
  mascot = create('mascot', { ...startPosition(), width: MASCOT, height: MASCOT, show: !hidden, transparent: true, hasShadow: false, focusable: false })
  panel = create('panel', { ...PANEL, show: false, backgroundColor: '#000000' })
  // pressing the chameleon must not close the overview: that press may be the start of a drag
  panel.on('blur', () => {
    if (!overMascot()) return hidePanel()
    // focus went elsewhere (Alt-Tab, a notification) while the cursor rested on the chameleon: close unless a drag began
    setTimeout(() => {
      if (!drag && panel.isVisible() && !panel.isFocused()) hidePanel()
    }, 400)
  })
  // Alt+F4 would destroy the windows the rest of the app keeps using
  for (const win of [mascot, panel]) {
    win.on('close', (event) => {
      if (quitting) return
      event.preventDefault()
      if (win === panel) hidePanel()
    })
  }
  screen.on('display-removed', keepOnScreen)
  screen.on('display-metrics-changed', keepOnScreen)
  setInterval(tick, 100)
}

/** Moves the chameleon back inside the nearest screen, after a drag or when a monitor goes away. */
function keepOnScreen() {
  if (mascot.isDestroyed()) return
  const b = mascot.getBounds()
  const { workArea: a } = screen.getDisplayMatching(b)
  const x = Math.min(Math.max(b.x, a.x), a.x + a.width - MASCOT)
  const y = Math.min(Math.max(b.y, a.y), a.y + a.height - MASCOT)
  if (x !== b.x || y !== b.y) {
    mascot.setBounds({ x, y, width: MASCOT, height: MASCOT })
    setConfig({ position: { x, y } })
  }
  if (panel.isVisible()) placePanel()
}

export function hidePanel() {
  if (!panel.isVisible()) return
  panel.hide()
  panelHiddenAt = Date.now()
  activeAt = Date.now()
}

function overMascot() {
  const cursor = screen.getCursorScreenPoint()
  const b = mascot.getBounds()
  return cursor.x >= b.x && cursor.x < b.x + b.width && cursor.y >= b.y && cursor.y < b.y + b.height
}

/** Left of the chameleon when there is room, otherwise right. */
function sideIsRight() {
  const m = mascot.getBounds()
  return m.x - PANEL.width - 8 < screen.getDisplayMatching(m).workArea.x
}

/** Puts the overview beside the chameleon, kept inside its screen. */
function placePanel(right = sideIsRight()) {
  placedAt = Date.now()
  const m = mascot.getBounds()
  const { workArea: a } = screen.getDisplayMatching(m)
  const height = Math.min(PANEL.height, a.height - 16)
  const wanted = right ? m.x + m.width + 8 : m.x - PANEL.width - 8
  const x = Math.min(Math.max(wanted, a.x + 8), a.x + a.width - PANEL.width - 8)
  const y = Math.min(Math.max(a.y + 8, m.y + m.height - height), a.y + a.height - height - 8)
  panel.setBounds({ x, y, width: PANEL.width, height })
}

export function showPanel() {
  placePanel()
  panel.show()
  panel.focus()
}

/** Opening Gauge again while it runs, perhaps hidden in the tray. */
export function showAll() {
  if (!mascot.isVisible()) mascot.showInactive()
  showPanel()
}

export function toggleMascot() {
  if (mascot.isVisible()) {
    hidePanel()
    mascot.hide()
  } else mascot.showInactive()
}

export function dragStart() {
  const cursor = screen.getCursorScreenPoint()
  const [x, y] = mascot.getPosition()
  drag = { dx: cursor.x - x, dy: cursor.y - y, startX: cursor.x, startY: cursor.y, moved: false, right: sideIsRight() }
}

export function dragMove() {
  if (!drag) return
  const cursor = screen.getCursorScreenPoint()
  if (Math.hypot(cursor.x - drag.startX, cursor.y - drag.startY) > 4) drag.moved = true
  if (!drag.moved || getConfig().locked) return
  mascot.setBounds({ x: cursor.x - drag.dx, y: cursor.y - drag.dy, width: MASCOT, height: MASCOT })
  if (!panel.isVisible()) return
  // moving the big window on every pointer event makes it lag behind: at most once a frame
  const right = drag.right
  clearTimeout(placeLater)
  const wait = 16 - (Date.now() - placedAt)
  if (wait <= 0) placePanel(right)
  else placeLater = setTimeout(() => placePanel(right), wait)
}

export function dragEnd() {
  if (!drag) return
  // catches up if the last movement was missed
  dragMove()
  // while locked nothing moved, so a wobbly click is still a click
  const moved = drag.moved && !getConfig().locked
  drag = null
  clearTimeout(placeLater)
  if (moved) {
    keepOnScreen()
    const [x, y] = mascot.getPosition()
    setConfig({ position: { x, y } })
    if (panel.isVisible()) {
      placePanel()
      // so that clicking elsewhere still closes the overview
      panel.focus()
    }
  } else if (panel.isVisible()) hidePanel()
  // clicking the mascot blurs the panel first; don't reopen what that click just closed
  else if (Date.now() - panelHiddenAt > 300) showPanel()
}

/** Follows the cursor: turns the chameleon's eye, and camouflages it when left alone. */
function tick() {
  if (mascot.isDestroyed() || !mascot.isVisible()) return
  const cursor = screen.getCursorScreenPoint()
  const b = mascot.getBounds()
  const vx = cursor.x - (b.x + b.width / 2)
  const vy = cursor.y - (b.y + b.height / 2)
  const distance = Math.hypot(vx, vy)
  const scale = distance > 0 ? Math.min(1, distance / 150) / distance : 0
  // face toward the middle of the display: on its right half, turn to face left
  const { workArea: a } = screen.getDisplayMatching(b)
  const flip = b.x + b.width / 2 > a.x + a.width / 2
  const look = { x: vx * scale, y: vy * scale, flip }
  // only when it visibly changes: each message redraws the see-through window
  if (flip !== lastLook.flip || Math.hypot(look.x - lastLook.x, look.y - lastLook.y) > 0.02) {
    lastLook = look
    mascot.webContents.send('look', look)
  }

  if (distance < MASCOT * 0.9 || drag || panel.isVisible()) activeAt = Date.now()
  const fade = getConfig().camouflage && Date.now() - activeAt > IDLE_MS
  if (fade !== passThrough) {
    passThrough = fade
    // while faded, clicks go to whatever is underneath
    mascot.setIgnoreMouseEvents(fade)
    // the page fades itself, smoothly; window opacity can only jump
    mascot.webContents.send('fade', fade ? FADED : 1)
  }
}
