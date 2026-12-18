import '@gauge/shared/styles.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Gauge',
  description: 'AI usage limits from your PC',
  appleWebApp: { capable: true, title: 'Gauge', statusBarStyle: 'black-translucent' },
  icons: { icon: [{ url: '/favicon.png', sizes: '48x48', type: 'image/png' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-touch-icon.png' },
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
