// Runs in a background utility process: reads Claude Code and Codex logs so the widget never stutters while big files are parsed.
// It keeps how far it got in each file, so after the first pass a refresh only reads what was added.
import type { LimitWindow } from '@gauge/shared'
import { basename } from 'node:path'
import { readNewLines, recentLogs, type LogFile } from './jsonl'
import type { UsageRecord } from './usage'

export interface CodexRecord extends UsageRecord {
  /** one id per model response: sub-agent and forked sessions copy their parent's lines, so the same response can appear twice */
  responseId?: string
}
export interface Reading { ts: number; limits: LimitWindow[]; plan: string | null }
export type JobInput = { op: 'claude'; since: number; dir: string } | { op: 'codex'; since: number; dirs: string[] }
export type Job = JobInput & { id: number }
export type Reply =
  | { id: number; ok: true; records: UsageRecord[]; readings?: Reading[] }
  | { id: number; ok: false; error: string }

/** Reading position in one file. A file that shrinks was rewritten, so it is read again from the start. */
interface Tracked { path: string; offset: number }

function resume(state: Tracked, file: LogFile, reset: () => void) {
  if (file.size < state.offset || state.path !== file.path) {
    // a different path with the same key is the same session moved to the archive: carry on where it was if it is as long
    if (file.size < state.offset) {
      state.offset = 0
      reset()
    }
    state.path = file.path
  }
}

// ---------- Claude Code ----------

interface ClaudeFile extends Tracked { records: Map<string, UsageRecord> }
const claudeFiles = new Map<string, ClaudeFile>()

function parseClaude(file: ClaudeFile, line: string) {
  if (!line.includes('"usage"')) return
  try {
    const entry = JSON.parse(line)
    const message = entry.message
    const u = message?.usage
    if (entry.type !== 'assistant' || !u || !message.model || message.model === '<synthetic>') return
    // a response is logged once per content block, and resumed sessions copy history: one key per response
    file.records.set(`${message.id}:${entry.requestId ?? ''}`, {
      ts: Date.parse(entry.timestamp),
      model: message.model,
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
      write1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0
    })
  } catch {
    // partial or foreign line
  }
}

async function claude(since: number, dir: string): Promise<UsageRecord[]> {
  const listed = await recentLogs(dir, since)
  const seen = new Set<string>()
  for (const f of listed) {
    seen.add(f.path)
    let state = claudeFiles.get(f.path)
    if (!state) claudeFiles.set(f.path, (state = { path: f.path, offset: 0, records: new Map() }))
    const s = state
    resume(s, f, () => s.records.clear())
    s.offset = await readNewLines(f, s.offset, (line) => parseClaude(s, line))
  }
  for (const key of claudeFiles.keys()) if (!seen.has(key)) claudeFiles.delete(key)

  const merged = new Map<string, UsageRecord>()
  const now = Date.now() + 5 * 60000
  for (const s of claudeFiles.values()) {
    for (const [key, r] of s.records) {
      if (r.ts < since) s.records.delete(key)
      else if (r.ts <= now) merged.set(key, r)
    }
  }
  return [...merged.values()]
}

// ---------- Codex ----------

interface CodexFile extends Tracked {
  model: string
  /** lines before this ordinal were copied from the parent session */
  skipBelow: number
  /** the session this one works for, such as the one an auto-review checks */
  parent?: string
  lastTotal: number
  /** responses from `token_usage_record` lines; when a file has none, `counted` holds what `token_count` events showed */
  responses: CodexRecord[]
  counted: CodexRecord[]
  reading?: Reading
}
const codexFiles = new Map<string, CodexFile>()

const windowLabel = (minutes: number) =>
  minutes === 300 ? '5-hour' : minutes === 10080 ? 'Weekly' : minutes >= 1440 ? `${Math.round(minutes / 1440)}-day` : `${Math.round(minutes / 60)}-hour`

/** The session id at the end of the file name stays the same when Codex moves the file to its archive. */
const sessionKey = (path: string) => basename(path).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? path

function usageRecord(ts: number, model: string, u: Record<string, number | undefined>, priceAs?: string): CodexRecord {
  const cached = u.cached_input_tokens ?? 0
  const cacheWrite = u.cache_write_input_tokens ?? 0
  return {
    ts,
    model,
    priceAs,
    input: Math.max(0, (u.input_tokens ?? 0) - cached - cacheWrite),
    output: u.output_tokens ?? 0,
    cacheRead: cached,
    cacheWrite,
    write1h: 0
  }
}

function parseCodex(s: CodexFile, line: string) {
  if (!/"(token_count|token_usage_record|turn_context|session_meta)"/.test(line)) return
  try {
    const entry = JSON.parse(line)
    if (entry.type === 'session_meta') {
      const p = entry.payload ?? {}
      const start = Math.max(Number(p.subagent_history_start_ordinal) || 0, Number(p.forked_from_ordinal_exclusive) || 0)
      if (start > s.skipBelow) s.skipBelow = start
      if (typeof p.parent_thread_id === 'string') s.parent = p.parent_thread_id
      return
    }
    if (typeof entry.ordinal === 'number' && entry.ordinal < s.skipBelow) return
    const ts = Date.parse(entry.timestamp)
    if (entry.type === 'turn_context') {
      s.model = entry.payload?.model ?? s.model
      return
    }
    if (entry.type === 'token_usage_record') {
      const p = entry.payload
      if (!p?.usage) return
      s.responses.push({ ...usageRecord(ts, p.model ?? s.model, p.usage), responseId: p.response_id })
      return
    }
    if (entry.type !== 'event_msg' || entry.payload?.type !== 'token_count') return
    const { info, rate_limits: rate } = entry.payload

    if (rate && (rate.limit_id ?? 'codex') === 'codex' && ts >= (s.reading?.ts ?? 0)) {
      const limits = [rate.primary, rate.secondary].flatMap((w) =>
        w && typeof w.used_percent === 'number'
          ? [{ label: windowLabel(w.window_minutes), usedPercent: w.used_percent, resetsAt: w.resets_at ? w.resets_at * 1000 : null }]
          : []
      )
      s.reading = { ts, limits, plan: rate.plan_type ?? s.reading?.plan ?? null }
    }

    // The same event is re-emitted when only the limits change, so count only when the running total moves.
    const total = info?.total_token_usage?.total_tokens
    const u = info?.last_token_usage
    if (!u || total === undefined || total === s.lastTotal) return
    const first = s.lastTotal === -1
    s.lastTotal = total
    // a session that starts with a total bigger than its own turn carries usage from the session it came from
    if (first && total !== u.total_tokens) return
    s.counted.push(usageRecord(ts, s.model, u))
  } catch {
    // partial or foreign line
  }
}

async function codex(since: number, dirs: string[]) {
  const seen = new Set<string>()
  for (const dir of dirs) {
    for (const f of await recentLogs(dir, since)) {
      const key = sessionKey(f.path)
      if (seen.has(key)) continue
      seen.add(key)
      let state = codexFiles.get(key)
      if (!state) codexFiles.set(key, (state = { path: f.path, offset: 0, model: 'unknown', skipBelow: 0, lastTotal: -1, responses: [], counted: [] }))
      const s = state
      resume(s, f, () => {
        Object.assign(s, { model: 'unknown', skipBelow: 0, lastTotal: -1, responses: [], counted: [], reading: undefined })
      })
      s.offset = await readNewLines(f, s.offset, (line) => parseCodex(s, line))
    }
  }
  for (const key of codexFiles.keys()) if (!seen.has(key)) codexFiles.delete(key)

  const now = Date.now() + 5 * 60000
  const byResponse = new Map<string, CodexRecord>()
  const records: CodexRecord[] = []
  for (const s of codexFiles.values()) {
    s.responses = s.responses.filter((r) => r.ts >= since)
    s.counted = s.counted.filter((r) => r.ts >= since)
    // a model with no list price (the auto-review one) is estimated at the model of the session it works for
    const parentModel = s.parent ? codexFiles.get(s.parent)?.model : undefined
    for (const r of s.responses.length ? s.responses : s.counted) {
      if (r.ts > now) continue
      // set once, so it keeps the parent's model from when the response happened
      if (!r.priceAs && parentModel && parentModel !== 'unknown' && r.model !== parentModel) r.priceAs = parentModel
      if (r.responseId) byResponse.set(r.responseId, r)
      else records.push(r)
    }
  }
  const readings = [...codexFiles.values()].flatMap((s) => (s.reading ? [s.reading] : [])).sort((a, b) => a.ts - b.ts)
  return { records: [...records, ...byResponse.values()], readings }
}

// one job at a time, so two passes never read the same new lines twice
let queue: Promise<unknown> = Promise.resolve()

process.parentPort.on('message', ({ data: job }: { data: Job }) => {
  queue = queue.then(async () => {
    let reply: Reply
    try {
      reply = job.op === 'claude' ? { id: job.id, ok: true, records: await claude(job.since, job.dir) } : { id: job.id, ok: true, ...(await codex(job.since, job.dirs)) }
    } catch (error) {
      reply = { id: job.id, ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 140) }
    }
    process.parentPort.postMessage(reply)
  })
})
