import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Provider } from './types'
import { SetupNeeded } from './types'
import { HttpError, cached, card, exists, getJson, money, nextMonthUtc } from './util'

// GitHub's documented billing API. It only covers Copilot plans you pay for yourself;
// a plan billed through an organization does not show up here.

const run = promisify(execFile)
const appData = process.env.APPDATA ?? ''

const ALLOWANCES = [
  { value: '50', label: 'Copilot Free (50 / month)' },
  { value: '300', label: 'Copilot Pro (300 / month)' },
  { value: '1500', label: 'Copilot Pro+ (1500 / month)' }
]

interface UsageItem { model?: string; grossQuantity?: number; netAmount?: number }
interface Report { usageItems?: UsageItem[] }

async function ghToken() {
  try {
    return (await run('gh', ['auth', 'token'], { timeout: 5000, windowsHide: true })).stdout.trim() || null
  } catch {
    return null
  }
}

const fetchReport = cached<{ login: string; report: Report }>(10 * 60000)

export const copilot: Provider = {
  id: 'copilot',
  name: 'GitHub Copilot',
  kind: 'builtin',
  autoEnable: true,
  settings: [
    { key: 'allowance', label: 'Your plan', options: ALLOWANCES },
    {
      key: 'token',
      label: 'GitHub token (optional)',
      secret: true,
      placeholder: 'github_pat_…',
      help: 'Leave empty to use your GitHub CLI login (needs: gh auth refresh -s user). Or make a fine-grained token with “Plan: read”.'
    }
  ],
  detect: async () =>
    (await exists(join(appData, 'Code', 'User', 'globalStorage', 'github.copilot-chat'))) ||
    (await exists(join(appData, 'Code', 'User', 'globalStorage', 'github.copilot'))),
  async collect({ settings }) {
    const token = settings.token || (await ghToken())
    if (!token) throw new SetupNeeded('Add a GitHub token, or sign in with the GitHub CLI.')
    const headers = { authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' }
    let login: string
    let report: Report
    try {
      ;({ login, report } = await fetchReport(token.slice(-12), async () => {
        const user = await getJson<{ login: string }>('https://api.github.com/user', headers)
        const now = new Date()
        const query = `year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}`
        return { login: user.login, report: await getJson<Report>(`https://api.github.com/users/${user.login}/settings/billing/premium_request/usage?${query}`, headers) }
      }))
    } catch (error) {
      if (error instanceof HttpError && [401, 403, 404].includes(error.status))
        throw new SetupNeeded(
          settings.token
            ? 'GitHub refused the token. It needs the “Plan: read” permission, on a Copilot plan you pay for yourself.'
            : 'Run “gh auth refresh -s user”, or add a token with “Plan: read”.'
        )
      throw error
    }

    const items = report.usageItems ?? []
    const used = items.reduce((sum, i) => sum + (i.grossQuantity ?? 0), 0)
    const extra = items.reduce((sum, i) => sum + (i.netAmount ?? 0), 0)
    const allowance = Number(settings.allowance || 0)
    const byModel = new Map<string, number>()
    for (const i of items) byModel.set(i.model ?? 'other', (byModel.get(i.model ?? 'other') ?? 0) + (i.grossQuantity ?? 0))

    return card({
      id: 'copilot',
      name: 'GitHub Copilot',
      plan: ALLOWANCES.find((a) => a.value === settings.allowance)?.label.split(' (')[0] ?? null,
      note: allowance ? null : `Pick your plan on the Providers screen to see a %. Signed in as ${login}.`,
      limits: allowance ? [{ label: 'Premium requests', usedPercent: (used / allowance) * 100, resetsAt: nextMonthUtc() }] : [],
      items: [
        { label: 'Premium requests this month', value: `${Math.round(used)}${allowance ? ` of ${allowance}` : ''}` },
        ...(extra > 0 ? [{ label: 'Billed beyond plan', value: money(extra) }] : []),
        ...[...byModel].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([model, n]) => ({ label: model, value: `${Math.round(n)} requests` }))
      ]
    })
  }
}
