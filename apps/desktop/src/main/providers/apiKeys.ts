import type { LimitWindow } from '@gauge/shared'
import type { Provider, SettingField } from './types'
import { SetupNeeded } from './types'
import { HttpError, cached, card, getJson, money, monthStartUtc, nextMonthUtc } from './util'

// Accounts you reach with an API key. Off until you switch them on and add a key.

const budgetField: SettingField = { key: 'budget', label: 'Monthly budget in USD (optional)', placeholder: '50', help: 'Turns this month’s spend into a % on the bar.' }

function budgetLimit(spent: number, budget: string): LimitWindow[] {
  const amount = Number(budget)
  return amount > 0 ? [{ label: 'Monthly budget', usedPercent: (spent / amount) * 100, resetsAt: nextMonthUtc() }] : []
}

function explain(error: unknown, what: string): never {
  if (error instanceof HttpError && (error.status === 401 || error.status === 403)) throw new SetupNeeded(`${what} was refused (HTTP ${error.status}). Check the key.`)
  throw error
}

const openRouterCache = cached<{ total_credits: number; total_usage: number }>(5 * 60000)

export const openrouter: Provider = {
  id: 'openrouter',
  name: 'OpenRouter',
  kind: 'builtin',
  autoEnable: false,
  settings: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-or-…', help: 'Organization accounts need a management key.' }],
  detect: async () => true,
  async collect({ settings }) {
    if (!settings.apiKey) throw new SetupNeeded('Add your OpenRouter API key.')
    const data = await openRouterCache(settings.apiKey.slice(-8), () =>
      getJson<{ data: { total_credits: number; total_usage: number } }>('https://openrouter.ai/api/v1/credits', { authorization: `Bearer ${settings.apiKey}` }).then((r) => r.data)
    ).catch((e) => explain(e, 'The key'))
    const left = data.total_credits - data.total_usage
    return card({
      id: 'openrouter',
      name: 'OpenRouter',
      limits: data.total_credits > 0 ? [{ label: 'Credits used', usedPercent: (data.total_usage / data.total_credits) * 100, resetsAt: null }] : [],
      items: [
        { label: 'Credits left', value: money(left) },
        { label: 'Used of purchased', value: `${money(data.total_usage)} of ${money(data.total_credits)}` }
      ]
    })
  }
}

interface Page<T> { data: T[]; has_more: boolean; next_page: string | null }

/** Follows next_page links; the reports return at most one month of daily buckets anyway. */
async function allPages<T>(first: string, headers: Record<string, string>): Promise<T[]> {
  const out: T[] = []
  let url: string | null = first
  for (let i = 0; url && i < 10; i++) {
    const page: Page<T> = await getJson<Page<T>>(url, headers)
    out.push(...page.data)
    url = page.has_more && page.next_page ? `${first}&page=${encodeURIComponent(page.next_page)}` : null
  }
  return out
}

const openAiCache = cached<number>(10 * 60000)

export const openaiApi: Provider = {
  id: 'openai-api',
  name: 'OpenAI API',
  kind: 'builtin',
  autoEnable: false,
  settings: [{ key: 'adminKey', label: 'Admin key', secret: true, placeholder: 'sk-admin-…', help: 'Spend reports need an organization admin key, not a normal key.' }, budgetField],
  detect: async () => true,
  async collect({ settings }) {
    if (!settings.adminKey) throw new SetupNeeded('Add an OpenAI admin key.')
    const spent = await openAiCache(settings.adminKey.slice(-8), async () => {
      const start = Math.floor(monthStartUtc() / 1000)
      const buckets = await allPages<{ results: { amount?: { value?: number } }[] }>(
        `https://api.openai.com/v1/organization/costs?start_time=${start}&bucket_width=1d&limit=31`,
        { authorization: `Bearer ${settings.adminKey}` }
      )
      return buckets.flatMap((b) => b.results).reduce((sum, r) => sum + (r.amount?.value ?? 0), 0)
    }).catch((e) => explain(e, 'The admin key'))
    return card({ id: 'openai-api', name: 'OpenAI API', limits: budgetLimit(spent, settings.budget), items: [{ label: 'Spent this month', value: money(spent) }] })
  }
}

const anthropicCache = cached<number>(10 * 60000)

export const anthropicApi: Provider = {
  id: 'anthropic-api',
  name: 'Anthropic API',
  kind: 'builtin',
  autoEnable: false,
  settings: [{ key: 'adminKey', label: 'Admin key', secret: true, placeholder: 'sk-ant-admin…', help: 'Cost reports need an Admin API key from the Claude Console.' }, budgetField],
  detect: async () => true,
  async collect({ settings }) {
    if (!settings.adminKey) throw new SetupNeeded('Add an Anthropic admin key.')
    const spent = await anthropicCache(settings.adminKey.slice(-8), async () => {
      const start = new Date(monthStartUtc()).toISOString()
      const buckets = await allPages<{ results: { amount?: string }[] }>(
        `https://api.anthropic.com/v1/organizations/cost_report?starting_at=${encodeURIComponent(start)}&bucket_width=1d&limit=31`,
        { 'x-api-key': settings.adminKey, 'anthropic-version': '2023-06-01' }
      )
      // amounts are decimal strings in cents
      return buckets.flatMap((b) => b.results).reduce((sum, r) => sum + Number(r.amount ?? 0), 0) / 100
    }).catch((e) => explain(e, 'The admin key'))
    return card({ id: 'anthropic-api', name: 'Anthropic API', limits: budgetLimit(spent, settings.budget), items: [{ label: 'Spent this month', value: money(spent) }] })
  }
}
