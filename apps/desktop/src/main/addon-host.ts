// Runs inside a separate utility process: loads one add-on file, does one job, reports back.
// The widget kills this process if it takes too long, so a stuck add-on cannot freeze anything.
import { pathToFileURL } from 'node:url'

interface Job { op: 'describe' | 'collect'; file: string; ctx?: unknown }

process.parentPort.once('message', async ({ data }: { data: Job }) => {
  let reply: { ok: true; value: unknown } | { ok: false; error: string }
  try {
    const mod = await import(pathToFileURL(data.file).href)
    const addon = mod.default ?? mod
    if (data.op === 'describe') reply = { ok: true, value: { id: addon.id, name: addon.name, settings: addon.settings ?? [] } }
    else {
      if (typeof addon.collect !== 'function') throw new Error('the file has no collect() function')
      // a JSON round trip drops anything that cannot cross to the widget
      reply = { ok: true, value: JSON.parse(JSON.stringify((await addon.collect(data.ctx)) ?? null)) }
    }
  } catch (error) {
    reply = { ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 140) }
  }
  process.parentPort.postMessage(reply)
})
