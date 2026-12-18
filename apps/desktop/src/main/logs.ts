import { utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import type { CodexRecord, JobInput, Reading, Reply } from './logs-worker'
import type { UsageRecord } from './usage'

/** One long-lived background process reads the logs; it keeps its place in each file between refreshes. */
let worker: UtilityProcess | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>()

function start() {
  const child = utilityProcess.fork(join(__dirname, 'logs-worker.js'), [], { serviceName: 'Gauge log reader', stdio: 'ignore' })
  child.on('message', (reply: Reply) => {
    waiting.get(reply.id)?.resolve(reply)
    waiting.delete(reply.id)
  })
  child.on('exit', () => {
    if (worker === child) worker = null
    // the next request starts a fresh reader, which reads everything again from the start
    for (const w of waiting.values()) w.reject(new Error('the log reader stopped'))
    waiting.clear()
  })
  return child
}

function ask(job: JobInput): Promise<Reply> {
  worker ??= start()
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker!.postMessage({ ...job, id })
  })
}

/**
 * At most one request per tool in flight. A caller that arrives meanwhile waits for one follow-up pass,
 * shared with everyone else who arrives, so lines written during a pass are never missed.
 */
const inFlight = new Map<string, Promise<Reply>>()
const queued = new Map<string, Promise<Reply>>()
function run(key: string, job: JobInput): Promise<Reply> {
  const p = ask(job).finally(() => inFlight.delete(key))
  inFlight.set(key, p)
  return p
}
function shared(key: string, job: JobInput) {
  const current = inFlight.get(key)
  let p: Promise<Reply>
  if (!current) p = run(key, job)
  else {
    p =
      queued.get(key) ??
      current
        .catch(() => undefined)
        .then(() => {
          queued.delete(key)
          return run(key, job)
        })
    queued.set(key, p)
  }
  return p.then((reply) => {
    if (!reply.ok) throw new Error(reply.error)
    return reply
  })
}

export async function claudeRecords(since: number, dir: string): Promise<UsageRecord[]> {
  return (await shared('claude', { op: 'claude', since, dir })).records
}

export async function codexRecords(since: number, dirs: string[]): Promise<{ records: CodexRecord[]; readings: Reading[] }> {
  const reply = await shared('codex', { op: 'codex', since, dirs })
  return { records: reply.records, readings: reply.readings ?? [] }
}

export function stopLogReader() {
  worker?.kill()
  worker = null
}
