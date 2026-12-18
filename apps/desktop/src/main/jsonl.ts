import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export interface LogFile { path: string; mtime: number; size: number }

/** All .jsonl files under `root` modified at or after `since`. */
export async function recentLogs(root: string, since: number): Promise<LogFile[]> {
  let names: string[]
  try {
    names = await readdir(root, { recursive: true })
  } catch {
    return []
  }
  const out: LogFile[] = []
  for (const name of names) {
    if (!name.endsWith('.jsonl')) continue
    const path = join(root, name)
    try {
      const s = await stat(path)
      if (s.mtimeMs >= since) out.push({ path, mtime: s.mtimeMs, size: s.size })
    } catch {
      // removed while scanning
    }
  }
  return out
}

/** Reads complete lines added after `offset`; returns the offset to resume from. */
export async function readNewLines(file: LogFile, offset: number, onLine: (line: string) => void): Promise<number> {
  if (file.size <= offset) return offset
  let pending: Buffer[] = []
  let consumed = offset
  for await (const chunk of createReadStream(file.path, { start: offset, end: file.size - 1 }) as AsyncIterable<Buffer>) {
    let start = 0
    let nl: number
    while ((nl = chunk.indexOf(10, start)) !== -1) {
      pending.push(chunk.subarray(start, nl))
      const line = Buffer.concat(pending)
      consumed += line.length + 1
      pending = []
      start = nl + 1
      if (line.length) onLine(line.toString('utf8'))
    }
    if (start < chunk.length) pending.push(chunk.subarray(start))
  }
  return consumed
}
