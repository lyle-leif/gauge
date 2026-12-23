import '@gauge/shared/styles.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import splashSizes from '../lib/splash-sizes.json'

/** iPhone shows one of these from the tap on the icon until the page paints. It must match the screen exactly. */
const startupImage = splashSizes.map(({ width, height, scale }) => ({
  url: `/splash/${width * scale}x${height * scale}.png`,
  media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: portrait)`
}))

export const metadata: Metadata = {
  title: 'Gauge',
  description: 'AI usage limits from your PC',
  appleWebApp: { capable: true, title: 'Gauge', statusBarStyle: 'black-translucent', startupImage },
  icons: { icon: [{ url: '/favicon.png', sizes: '48x48', type: 'image/png' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  // Next only writes the newer mobile-web-app-capable; iOS needs this one to show the startup images
  other: { 'apple-mobile-web-app-capable': 'yes' },
  robots: { index: false }
}

export const viewport: Viewport = { themeColor: '#000000', viewportFit: 'cover' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
