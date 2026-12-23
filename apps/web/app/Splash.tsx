import { useEffect, useState } from 'react'

const FADE = 350 // keep in step with .splash in globals.css

/** Logo and name shown until the page has something to show. Same art as public/logo.svg and the iPhone startup images. */
export function Splash({ done }: { done: boolean }) {
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!done) return
    // a timer, not transitionend: that never fires when reduced motion turns the fade off
    const timer = setTimeout(() => setGone(true), FADE)
    return () => clearTimeout(timer)
  }, [done])
  if (gone) return null
  return (
    <div className={done ? 'splash done' : 'splash'} role="status" aria-label="Loading Gauge">
      <svg viewBox="0 0 512 512" width="112" height="112" aria-hidden="true">
        <rect width="512" height="512" rx="113" fill="#0b1a0e" />
        <circle cx="256" cy="256" r="170" fill="#3ccf4e" />
        <path d="M 118 354 A 170 170 0 1 1 394 354" fill="none" stroke="#f2c81f" strokeWidth="30" strokeLinecap="round" />
        <path d="M 394 354 A 170 170 0 0 1 362 386" fill="none" stroke="#ef4a3c" strokeWidth="30" strokeLinecap="round" />
        <circle cx="256" cy="256" r="100" fill="#e9f7d6" />
        <circle cx="278" cy="244" r="54" fill="#0b1a0e" />
        <circle cx="296" cy="222" r="18" fill="#ffffff" />
      </svg>
      <span>Gauge</span>
    </div>
  )
}
