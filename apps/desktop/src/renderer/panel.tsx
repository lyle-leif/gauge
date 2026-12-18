import { Overview, fmtDuration } from '@gauge/shared'
import '@gauge/shared/styles.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { PhoneInfo } from '../main/sync'
import './panel.css'
import { Providers } from './Providers'
import { useSnapshot } from './useSnapshot'

function Phone() {
  const [info, setInfo] = useState<PhoneInfo | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const load = () =>
    window.gauge.phoneInfo().then((i) => {
      setInfo(i)
      setUrl(i.webUrl)
    })
  useEffect(() => void load(), [])

  return (
    <section className="card">
      <h2>Phone</h2>
      <form
        className="row"
        style={{ marginTop: 8 }}
        onSubmit={async (e) => {
          e.preventDefault()
          const ok = await window.gauge.setWebUrl(url)
          setError(ok ? '' : 'Use an https:// address.')
          if (ok) await load()
        }}
      >
        <input style={{ flex: 1, minWidth: 0 }} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-gauge.vercel.app" />
        <button>Save</button>
      </form>
      {error && <p className="note">{error}</p>}
      {info?.qr && (
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <img src={info.qr} width={200} height={200} alt="Pairing QR code" />
          <p className="muted">Scan with your phone camera. Anyone with this code can see your usage numbers.</p>
          <button
            style={{ marginTop: 8 }}
            onClick={async () => {
              await window.gauge.revokePhone()
              await load()
            }}
          >
            Disconnect all phones
          </button>
        </div>
      )}
      <p className="muted">{info?.status}</p>
    </section>
  )
}

type View = 'overview' | 'providers' | 'phone'
const VIEWS: { id: View; label: string }[] = [
  { id: 'overview', label: 'Usage' },
  { id: 'providers', label: 'Providers' },
  { id: 'phone', label: 'Phone' }
]

function Panel() {
  const { snapshot, now } = useSnapshot()
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<View>('overview')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.gauge.closePanel()
    window.addEventListener('keydown', onKey)
    const off = window.gauge.onShowView(setView)
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [])

  return (
    <main style={{ height: '100vh', overflowY: 'auto', padding: 10, background: 'var(--bg)' }}>
      <header className="row" style={{ marginBottom: 6 }}>
        <nav className="tabs">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </nav>
        <button
          disabled={busy}
          title="Refresh"
          onClick={async () => {
            setBusy(true)
            await window.gauge.refresh()
            setBusy(false)
          }}
        >
          {busy ? '…' : '↻'}
        </button>
      </header>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        {snapshot ? (now - snapshot.generatedAt < 60000 ? 'Updated just now' : `Updated ${fmtDuration(now - snapshot.generatedAt)} ago`) : 'Reading usage…'}
      </p>
      {view === 'phone' && <Phone />}
      {view === 'providers' && <Providers />}
      {view === 'overview' && snapshot && <Overview snapshot={snapshot} now={now} />}
      {view === 'overview' && snapshot && !snapshot.tools.length && <p className="muted">No providers are on. Open Providers to switch some on.</p>}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Panel />)
