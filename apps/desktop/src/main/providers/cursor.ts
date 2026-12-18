import { join } from 'node:path'
import type { LimitWindow } from '@gauge/shared'
import type { Provider } from './types'
import { SetupNeeded } from './types'
import { HttpError, cached, card, exists, getJson, money } from './util'

// Cursor has no public usage API. This reads the login Cursor itself stored and asks the same
// endpoint its dashboard uses, so it can break when Cursor changes. The token is never saved.

const appData = process.env.APPDATA ?? join(process.env.HOME ?? '', '.config')
const dbPath = join(appData, 'Cursor', 'User', 'globalStorage', 'state.vscdb')

async function readLogin() {
  if (!(await exists(dbPath))) return null
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const get = (key: string) => (db.prepare('SELECT value FROM ItemTable WHERE key = ?').get(key) as { value?: string } | undefined)?.value ?? null
    return { token: get('cursorAuth/accessToken'), plan: get('cursorAuth/stripeMembershipType') }
  } finally {
    db.close()
  }
}

/** The dashboard cookie is "<user id>::<token>"; the user id is the JWT subject after "|". */
function sessionCookie(token: string) {
  const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: string }
  const userId = payload.sub?.split('|').pop()
  if (!userId) throw new Error('unrecognized Cursor login')
  return `WorkosCursorSessionToken=${encodeURIComponent(`${userId}::${token}`)}`
}

interface Part { used?: number; limit?: number | null; remaining?: number | null; enabled?: boolean }
interface Summary {
  billingCycleStart?: string
  billingCycleEnd?: string
  membershipType?: string
  individualUsage?: { plan?: Part; onDemand?: Part }
}

const cents = (n: number | null | undefined) => money((n ?? 0) / 100)
const fetchSummary = cached<Summary>(5 * 60000)

export const cursor: Provider = {
  id: 'cursor',
  name: 'Cursor',
  kind: 'builtin',
  autoEnable: true,
  detect: () => exists(join(appData, 'Cursor')),
  async collect() {
    const login = await readLogin()
    if (!login?.token) throw new SetupNeeded('Sign in to Cursor to see its usage.')
    let summary: Summary
    try {
      summary = await fetchSummary(login.token.slice(-16), () =>
        getJson<Summary>('https://cursor.com/api/usage-summary', { cookie: sessionCookie(login.token!) })
      )
    } catch (error) {
      if (error instanceof HttpError && (error.status === 401 || error.status === 403)) throw new SetupNeeded('Cursor login expired. Open Cursor once to renew it.')
      throw error
    }
    const plan = summary.individualUsage?.plan
    const onDemand = summary.individualUsage?.onDemand
    if (!plan) throw new Error('Cursor changed its usage format')
    const resetsAt = summary.billingCycleEnd ? Date.parse(summary.billingCycleEnd) : null
    const limits: LimitWindow[] = []
    if (plan.limit) limits.push({ label: 'Included usage', usedPercent: ((plan.used ?? 0) / plan.limit) * 100, resetsAt })
    if (onDemand?.enabled && onDemand.limit) limits.push({ label: 'On-demand budget', usedPercent: ((onDemand.used ?? 0) / onDemand.limit) * 100, resetsAt })
    return card({
      id: 'cursor',
      name: 'Cursor',
      plan: summary.membershipType ?? login.plan,
      limits,
      items: [
        { label: 'Included used', value: plan.limit ? `${cents(plan.used)} of ${cents(plan.limit)}` : cents(plan.used) },
        ...(onDemand?.enabled ? [{ label: 'On-demand spent', value: cents(onDemand.used) }] : [])
      ]
    })
  }
}
