'use client'

import { Chameleon, Overview, fmtDuration, moodFor, worstLimit, type Snapshot } from '@gauge/shared'
import { useCallback, useEffect, useRef, useState } from 'react'

const KEY = 'gauge.secret'
const CACHE = 'gauge.snapshot'

/** Accepts the whole pairing link or just the code after "#k=". */
const readSecret = (text: string) => text.trim().match(/(?:^|#k=)([A-Za-z0-9_-]{43})$/)?.[1] ?? null

export default function Page() {
  const [secret, setSecret] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [message, setMessage] = useState('')
  const [now, setNow] = useState(0)
  const [ready, setReady] = useState(false)
  /** generatedAt of the copy on screen; lets the server answer 304 when nothing changed */
  const seen = useRef(0)

  useEffect(() => {
    const pair = () => {
      const fromLink = readSecret(location.hash)
      if (fromLink) {
        localStorage.setItem(KEY, fromLink)
        localStorage.removeItem(CACHE)
        // keep the secret out of the address bar and history
        history.replaceState(null, '', location.pathname)
      }
      setSecret(localStorage.getItem(KEY))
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
    if (!secret) return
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

  if (!ready) return null

  const worst = worstLimit(snapshot, now)
  const age = snapshot ? now - snapshot.generatedAt : 0

  return (
    <main>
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
  )
}
