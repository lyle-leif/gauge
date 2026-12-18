/** Copied to the providers folder on first run as example-provider.mjs. */
export const exampleAddon = `// Gauge add-on example.
//
// Any .mjs file in this folder shows up on Gauge's Providers screen, switched off.
// When you switch it on, Gauge runs collect() every refresh, in a separate process,
// and stops it if it takes longer than 15 seconds.
//
// Only switch on files you wrote or trust: an add-on can do anything a program on your PC can.

export default {
  name: 'Example provider',

  // Fields shown on the Providers screen. Secret fields are stored encrypted.
  settings: [
    { key: 'apiKey', label: 'API key', secret: true, placeholder: 'paste a key' },
    { key: 'monthlyLimit', label: 'Monthly limit', placeholder: '100' }
  ],

  // Return a card. Every field except name is optional.
  async collect({ settings, previous }) {
    // A real add-on would read a log file or call an API here, for example:
    // const res = await fetch('https://api.example.com/usage', { headers: { authorization: 'Bearer ' + settings.apiKey } })
    // const usage = await res.json()

    if (!settings.monthlyLimit) {
      return { status: 'needs-setup', note: 'Set a monthly limit on the Providers screen.' }
    }

    const used = 42
    const limit = Number(settings.monthlyLimit)
    const now = new Date()
    return {
      name: 'Example provider',
      plan: 'Demo',
      limits: [
        {
          label: 'Monthly',
          usedPercent: (used / limit) * 100,
          resetsAt: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) // epoch ms, or null
        }
      ],
      items: [{ label: 'Requests used', value: used + ' of ' + limit }]
    }
  }
}
`
