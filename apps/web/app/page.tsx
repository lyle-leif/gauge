'use client'

import { Chameleon, Overview, fmtDuration, moodFor, worstLimit, type Snapshot } from '@gauge/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Splash } from './Splash'

const KEY = 'gauge.secret'
const CACHE = 'gauge.snapshot'
/** The splash stays at least this long after the page starts, so it never just flashes by */
const SPLASH_MIN = 700
/** and at most this long, so a request that hangs cannot hold the page back */
const SPLASH_MAX = 6000

/** Accepts the whole pairing link or just the code after "#k=". */
const readSecret = (text: string) => text.trim().match(/(?:^|#k=)([A-Za-z0-9_-]{43})$/)?.[1] ?? null

/** True inside the app opened from the home screen, as opposed to a browser tab. */
const isInstalled = () => Boolean((navigator as { standalone?: boolean }).standalone) || matchMedia('(display-mode: standalone)').matches
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

export default function Page() {
  const [secret, setSecret] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [message, setMessage] = useState('')
  const [now, setNow] = useState(0)
  const [ready, setReady] = useState(false)
  const [addHint, setAddHint] = useState(false)
  /** the splash has been dismissed; it never comes back while the app stays open */
  const [open, setOpen] = useState(false)
  /** generatedAt of the copy on screen; lets the server answer 304 when nothing changed */
  const seen = useRef(0)
  const loading = useRef(false)

  useEffect(() => {
    const pair = () => {
      const installed = isInstalled()
      const fromLink = readSecret(location.hash)
      if (fromLink) {
        // a different code is a new pairing: drop the old copy
        if (localStorage.getItem(KEY) !== fromLink) localStorage.removeItem(CACHE)
        localStorage.setItem(KEY, fromLink)
      }
      const stored = localStorage.getItem(KEY)
      if (installed) {
        // the installed app keeps its own copy: keep the secret out of the address bar and history
        if (fromLink) history.replaceState(null, '', location.pathname)
      } else if (stored && !fromLink) {
        // in the browser the code stays in the address after "#", which is never sent to the server,
        // so "Add to Home Screen" carries it into the installed app and nothing has to be pasted
        history.replaceState(null, '', `${location.pathname}#k=${stored}`)
      }
      setSecret(stored)
      setAddHint(!installed && isIOS() && Boolean(stored))
    }
    pair()
    try {
      setSnapshot(JSON.parse(localStorage.getItem(CACHE) ?? 'null'))
    } catch {
      localStorage.removeItem(CACHE)
    }
    setNow(Date.now())
    setReady(true)
    window.addEventListener('hashchange', pair)
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js')
    return () => window.removeEventListener('hashchange', pair)
  }, [])

  const load = useCallback(async () => {
    if (!secret || loading.current) return // a slow request must not stack up with the next poll
    loading.current = true
    try {
      const since = seen.current ? `?since=${seen.current}` : ''
      const res = await fetch(`/api/snapshot${since}`, { headers: { authorization: `Bearer ${secret}` }, cache: 'no-store' })
      if (res.status === 304) setMessage('')
      else if (res.ok) {
        const next = (await res.json()) as Snapshot
        seen.current = next.generatedAt
        setSnapshot(next)
        localStorage.setItem(CACHE, JSON.stringify(next))
        setMessage('')
      } else if (res.status === 404) setMessage('Nothing synced yet. Keep Gauge running on your PC.')
      else setMessage(`Could not load (HTTP ${res.status}).`)
    } catch {
      setMessage('You are offline. Showing the last copy.')
    } finally {
      loading.current = false
    }
    setNow(Date.now())
  }, [secret])

  useEffect(() => {
    seen.current = 0 // a new pairing must fetch a full copy
    void load()
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), 5000)
    const onVisible = () => document.visibilityState === 'visible' && void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  // something to show: the pairing form, a copy of the numbers, or why there is none
  const loaded = ready && Boolean(!secret || snapshot || message)
  useEffect(() => {
    if (!loaded) return
    const timer = setTimeout(() => setOpen(true), Math.max(0, SPLASH_MIN - performance.now()))
    return () => clearTimeout(timer)
  }, [loaded])
  useEffect(() => {
    const timer = setTimeout(() => setOpen(true), SPLASH_MAX)
    return () => clearTimeout(timer)
  }, [])

  // the splash is part of the prerendered page, so it paints before any script has loaded
  const splash = <Splash key="splash" done={open} />
  if (!ready) return <>{splash}</>

  const worst = worstLimit(snapshot, now)
  const age = snapshot ? now - snapshot.generatedAt : 0

  return (
    <>
      {splash}
      <main inert={!open}>
        <header className="hero">
          <Chameleon mood={worst ? moodFor(worst.percent) : 'unknown'} size={84} />
          <div>
            <h1>Gauge</h1>
            {worst && (
              <div>
                {worst.tool} {worst.label}: <b>{Math.round(worst.percent)}%</b>
              </div>
            )}
            {snapshot && <div className={age > 5 * 60000 ? 'note' : 'muted'}>PC last synced {age < 60000 ? 'just now' : `${fmtDuration(age)} ago`}</div>}
          </div>
        </header>

        {message && <p className="note">{message}</p>}
        {addHint && <p className="note">Paired. Now tap Share, then Add to Home Screen. The app opens already connected.</p>}

        {!secret && (
          <section className="card">
            <h2>Pair this phone</h2>
            <p>On your PC, right-click the Gauge tray icon, choose “Pair phone” and scan the code. Or paste the pairing link here.</p>
            <form
              className="pair"
              onSubmit={(e) => {
                e.preventDefault()
                const value = readSecret(String(new FormData(e.currentTarget).get('code')))
                if (!value) return setMessage('That is not a Gauge pairing link.')
                localStorage.setItem(KEY, value)
                setSecret(value)
                setAddHint(!isInstalled() && isIOS())
                if (!isInstalled()) history.replaceState(null, '', `${location.pathname}#k=${value}`)
                setMessage('')
              }}
            >
              <input name="code" type="password" autoComplete="off" placeholder="Pairing link" />
              <button>Pair</button>
            </form>
          </section>
        )}

        {secret && snapshot && <Overview snapshot={snapshot} now={now} />}

        {secret && (
          <div className="actions">
            <button onClick={() => void load()}>Refresh</button>
            {/* iOS gives a home screen app its own storage, so the code has to be carried over once */}
            <button onClick={() => void navigator.clipboard.writeText(secret).then(() => setMessage('Pairing code copied.'))}>Copy pairing code</button>
            <button
              onClick={() => {
                localStorage.removeItem(KEY)
                localStorage.removeItem(CACHE)
                history.replaceState(null, '', location.pathname)
                setAddHint(false)
                setSecret(null)
                setSnapshot(null)
                setMessage('')
              }}
            >
              Unpair
            </button>
          </div>
        )}
      </main>
    </>
  )
}
