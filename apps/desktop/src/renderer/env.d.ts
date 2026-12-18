import type { GaugeApi } from '../preload'

declare global {
  interface Window {
    gauge: GaugeApi
  }
}
