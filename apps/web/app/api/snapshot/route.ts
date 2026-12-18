import { createHash } from 'node:crypto'
import { getStore, type Store } from '../../../lib/store'
import { parseSnapshot } from '@gauge/shared/validate'

const TTL = 30 * 24 * 3600
const MAX_BYTES = 64 * 1024
const PER_MINUTE = 120

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Checks the rate limit and the device secret. Only a hash of the secret is used as the storage key. */
async function authorize(request: Request): Promise<{ store: Store; key: string } | Response> {
  const store = getStore()
  if (!store) return reply({ error: 'storage not configured' }, 503)
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'
  if ((await store.hit(`gauge:rate:${ip}:${Math.floor(Date.now() / 60000)}`, 120)) > PER_MINUTE) return reply({ error: 'slow down' }, 429)
  const secret = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  if (!secret) return reply({ error: 'unauthorized' }, 401)
  return { store, key: `gauge:snapshot:${createHash('sha256').update(secret).digest('hex')}` }
}

export async function GET(request: Request) {
  const auth = await authorize(request)
  if (auth instanceof Response) return auth
  const snapshot = (await auth.store.get(auth.key)) as { generatedAt?: number } | null
  // an unknown secret and a PC that has not synced yet look the same
  if (!snapshot) return reply({ error: 'nothing synced yet' }, 404)
  // the phone already has this copy
  const since = new URL(request.url).searchParams.get('since')
  if (since && Number(since) === snapshot.generatedAt) return new Response(null, { status: 304, headers: { 'Cache-Control': 'no-store' } })
  return reply(snapshot)
}

export async function PUT(request: Request) {
  const auth = await authorize(request)
  if (auth instanceof Response) return auth
  const text = await request.text()
  if (text.length > MAX_BYTES) return reply({ error: 'too large' }, 413)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return reply({ error: 'bad json' }, 400)
  }
  const snapshot = parseSnapshot(body)
  if (!snapshot) return reply({ error: 'bad snapshot' }, 400)
  await auth.store.set(auth.key, snapshot, TTL)
  return reply({ ok: true })
}

export async function DELETE(request: Request) {
  const auth = await authorize(request)
  if (auth instanceof Response) return auth
  await auth.store.del(auth.key)
  return reply({ ok: true })
}
