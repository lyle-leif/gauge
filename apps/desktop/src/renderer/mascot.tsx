import { Chameleon, moodFor, worstLimit } from '@gauge/shared'
import '@gauge/shared/styles.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useSnapshot } from './useSnapshot'

function Mascot() {
  const { snapshot, now } = useSnapshot()
  const [look, setLook] = useState({ x: 0, y: 0, flip: false })
  const [opacity, setOpacity] = useState(1)
  useEffect(() => window.gauge.onLook(setLook), [])
  useEffect(() => window.gauge.onFade(setOpacity), [])
  const worst = worstLimit(snapshot, now)
  return (
    <div
      style={{ width: '100vw', height: '100vh', display: 'grid', placeItems: 'center', cursor: 'pointer', userSelect: 'none', opacity, transition: 'opacity 0.4s ease' }}
      title={worst ? `${worst.tool} · ${worst.label}: ${Math.round(worst.percent)}% used` : 'Gauge'}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        window.gauge.dragStart()
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) window.gauge.dragMove()
      }}
      onPointerUp={() => window.gauge.dragEnd()}
      onPointerCancel={() => window.gauge.dragEnd()}
    >
      <Chameleon mood={worst ? moodFor(worst.percent) : 'unknown'} look={look} flip={look.flip} size={80} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Mascot />)
