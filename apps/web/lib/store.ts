import { Redis } from '@upstash/redis'

const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN

export interface Store {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>
  del(key: string): Promise<void>
  /** Adds one to a counter that disappears after `ttlSeconds`. */
  hit(key: string, ttlSeconds: number): Promise<number>
}

function redisStore(redis: Redis): Store {
  return {
    get: (key) => redis.get(key),
    set: async (key, value, ex) => void (await redis.set(key, value, { ex })),
    del: async (key) => void (await redis.del(key)),
    hit: async (key, ttl) => {
      const [count] = await redis.multi().incr(key).expire(key, ttl).exec<[number, number]>()
      return count
    }
  }
}

/** Stand-in for local development only; a deployment without Redis reports an error instead. */
function memoryStore(): Store {
  const data = new Map<string, { value: unknown; expires: number }>()
  const read = (key: string) => {
    const item = data.get(key)
    return item && item.expires > Date.now() ? item.value : null
  }
  const write = (key: string, value: unknown, ttl: number) => void data.set(key, { value, expires: Date.now() + ttl * 1000 })
  return {
    get: async (key) => read(key),
    set: async (key, value, ttl) => write(key, value, ttl),
    del: async (key) => void data.delete(key),
    hit: async (key, ttl) => {
      const count = ((read(key) as number | null) ?? 0) + 1
      write(key, count, ttl)
      return count
    }
  }
}

const shared = globalThis as { gaugeStore?: Store }

export function getStore(): Store | null {
  if (url && token) return (shared.gaugeStore ??= redisStore(new Redis({ url, token })))
  return process.env.VERCEL ? null : (shared.gaugeStore ??= memoryStore())
}
