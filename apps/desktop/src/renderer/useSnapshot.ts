import type { Snapshot } from '@gauge/shared'
import { useEffect, useState } from 'react'

export function useSnapshot() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const off = window.gauge.onSnapshot((s) => {
      setSnapshot(s)
      setNow(Date.now())
    })
    void window.gauge.getSnapshot().then((s) => s && setSnapshot(s))
    const clock = setInterval(() => setNow(Date.now()), 10000)
    return () => {
      off()
      clearInterval(clock)
    }
  }, [])
  return { snapshot, now }
}
