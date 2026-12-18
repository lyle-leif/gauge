import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@gauge/shared'],
  agentRules: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" }
        ]
      }
    ]
  }
}

export default config
