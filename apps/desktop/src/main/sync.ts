import type { Snapshot } from '@gauge/shared'
import QRCode from 'qrcode'
import { getConfig, getSecret, newSecret, setConfig } from './store'

export interface PhoneInfo {
  webUrl: string
  pairUrl: string | null
  qr: string | null
  status: string
}

let status = 'Not set up'
let nextTry = 0
let failures = 0

/** Only https, or http on this machine for local testing. */
export function normalizeUrl(input: string): string | null {
  if (!input.trim()) return ''
  try {
    const url = new URL(input.trim())
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    return url.protocol === 'https:' || (local && url.protocol === 'http:') ? url.origin : null
  } catch {
    return null
  }
}

function request(method: 'PUT' | 'DELETE', webUrl: string, secret: string, body?: Snapshot) {
  return fetch(`${webUrl}/api/snapshot`, {
    method,
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  })
}

const MIN_GAP = 5000
const HEARTBEAT = 55000
const OFFLINE_RETRY = 60000

let pending: Snapshot | null = null
let timer: NodeJS.Timeout | undefined
let lastSent = ''
let lastSentAt = 0

/** The snapshot without its timestamp, so only real changes count. */
const fingerprint = (snapshot: Snapshot) => JSON.stringify({ ...snapshot, generatedAt: 0 })

/** Uploads the aggregate numbers only; a Snapshot holds no prompts, paths or logins. Sends changes within a few seconds. */
export function push(snapshot: Snapshot) {
  pending = snapshot
  schedule()
}

function schedule() {
  if (timer) return
  timer = setTimeout(() => {
    timer = undefined
    void send()
  }, Math.max(0, nextTry - Date.now()))
}

let sending = false

async function send() {
  // never run two uploads at once; the newest `pending` goes out when this one ends
  if (sending) return
  const snapshot = pending
  const { webUrl } = getConfig()
  const secret = getSecret()
  if (!snapshot || !webUrl || !secret) return
  pending = null
  const print = fingerprint(snapshot)
  if (print === lastSent && Date.now() - lastSentAt < HEARTBEAT) return
  sending = true
  let answered = false
  try {
    const res = await request('PUT', webUrl, secret, snapshot)
    answered = true
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    failures = 0
    nextTry = Date.now() + MIN_GAP
    lastSent = print
    lastSentAt = Date.now()
    status = `Synced at ${new Date().toLocaleTimeString()}`
  } catch (error) {
    // no answer usually means this PC is offline: keep trying, so the phone catches up soon after it is back
    if (answered) failures++
    nextTry = Date.now() + (answered ? Math.min(15 * 60000, 30000 * 2 ** failures) : OFFLINE_RETRY)
    status = `Sync failed (${error instanceof Error ? error.message : 'error'}). Will retry.`
    pending ??= snapshot
  } finally {
    sending = false
    if (pending) schedule()
  }
}

export async function phoneInfo(): Promise<PhoneInfo> {
  const { webUrl } = getConfig()
  if (!webUrl) return { webUrl, pairUrl: null, qr: null, status: 'Enter the address of your deployed phone app.' }
  const secret = getSecret() ?? newSecret()
  // The secret sits after "#", which browsers never send to the server.
  const pairUrl = `${webUrl}/#k=${secret}`
  return { webUrl, pairUrl, qr: await QRCode.toDataURL(pairUrl, { margin: 2, width: 240 }), status }
}

export function setWebUrl(input: string): boolean {
  const webUrl = normalizeUrl(input)
  if (webUrl === null) return false
  setConfig({ webUrl })
  nextTry = 0
  lastSent = ''
  status = 'Waiting for first sync'
  return true
}

/** Deletes the uploaded copy and issues a new secret, so paired phones stop working. */
export async function revoke() {
  const { webUrl } = getConfig()
  const old = getSecret()
  let removed = true
  if (webUrl && old) removed = await request('DELETE', webUrl, old).then((r) => r.ok, () => false)
  newSecret()
  nextTry = 0
  lastSent = ''
  status = removed ? 'Old phones disconnected. Scan the new code.' : 'New code made, but the old uploaded copy could not be deleted; it expires in 30 days.'
}
