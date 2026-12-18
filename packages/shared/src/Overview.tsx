import { useEffect, useRef, useState } from 'react'
import { currentPercent, fmtCost, fmtDuration, fmtTokens, moodFor, totalTokens } from './format'
import type { AccountSummary, LimitWindow, Snapshot, ToolSnapshot, Totals } from './types'

/** `remembered` marks a limit of an account that is not signed in, so it is not being re-read. */
function LimitBar({ limit, now, remembered }: { limit: LimitWindow; now: number; remembered?: boolean }) {
  const percent = currentPercent(limit, now)
  const reset = limit.resetsAt === null ? '' : limit.resetsAt <= now ? (remembered ? 'reset since last seen' : 'has reset') : `resets in ${fmtDuration(limit.resetsAt - now)}`
  return (
    <div className="limit">
      <div className="row">
        <span>{limit.label}</span>
        <span>
          <b>{Math.round(percent)}%</b> used
        </span>
      </div>
      <div className="bar">
        <i className={`mood-${moodFor(percent)}`} style={{ width: `${percent}%` }} />
      </div>
      <div className="muted">{reset}</div>
    </div>
  )
}

/** Counts up (or down) to a new value over 400 ms, so live changes are easy to notice. */
function useAnimatedNumber(target: number) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const start = from.current
    if (start === target || typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = target
      setShown(target)
      return
    }
    const began = performance.now()
    let frame = 0
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - began) / 400))
      const value = start + (target - start) * (1 - (1 - t) ** 3)
      from.current = value
      setShown(value)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return shown
}

function Stat({ title, totals }: { title: string; totals: Totals }) {
  const tokens = useAnimatedNumber(totalTokens(totals))
  const cost = useAnimatedNumber(totals.cost)
  const detail = `Input ${fmtTokens(totals.input)} · output ${fmtTokens(totals.output)} · cache read ${fmtTokens(totals.cacheRead)} · cache write ${fmtTokens(totals.cacheWrite)}`
  return (
    <div className="stat" title={detail}>
      <span className="muted">{title}</span>
      <b>{fmtTokens(tokens)}</b>
      <span className="muted">≈ {fmtCost({ ...totals, cost })}</span>
    </div>
  )
}

function OtherAccounts({ accounts, hasTokenData, now }: { accounts: AccountSummary[]; hasTokenData: boolean; now: number }) {
  const [open, setOpen] = useState<string | null>(null)
  const keyed = accounts.map((account, i) => ({ account, key: `${i}:${account.name}` }))
  const selected = keyed.find((a) => a.key === open)?.account
  return (
    <div className="others">
      <div className="chips">
        {keyed.map(({ account, key }) => {
          const worst = account.limits.length ? Math.max(...account.limits.map((l) => currentPercent(l, now))) : null
          return (
            <button key={key} type="button" className="chip" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
              <span className="chip-name">{account.name}</span>
              <b className={`mood-${worst === null ? 'unknown' : moodFor(worst)}`}>{worst === null ? '–' : `${Math.round(worst)}%`}</b>
              {account.limitsAsOf !== null && <span className="muted">as of {fmtDuration(now - account.limitsAsOf)} ago</span>}
            </button>
          )
        })}
      </div>
      {selected && (
        <div className="other">
          <p className="other-name">{selected.name} · last seen limits</p>
          {selected.limits.map((limit) => (
            <LimitBar key={limit.label} limit={limit} now={now} remembered />
          ))}
          {!selected.limits.length && <p className="muted">Limit unavailable</p>}
          {hasTokenData && (
            <div className="stats">
              <Stat title="Today" totals={selected.today} />
              <Stat title="7 days" totals={selected.week} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ToolCard({ tool, now }: { tool: ToolSnapshot; now: number }) {
  return (
    <section className="card">
      <header className="row">
        <h2>
          {tool.name}
          {tool.account && ` · ${tool.account}`}
        </h2>
        {tool.plan && <span className="plan">{tool.plan}</span>}
      </header>
      {tool.note && <p className="note">{tool.note}</p>}
      {tool.limits.map((limit) => (
        <LimitBar key={limit.label} limit={limit} now={now} />
      ))}
      {!tool.limits.length && !tool.items?.length && !tool.note && <p className="muted">Limit unavailable</p>}
      {tool.items && tool.items.length > 0 && (
        <table>
          <tbody>
            {tool.items.map((item, i) => (
              <tr key={i}>
                <td>{item.label}</td>
                <td>{item.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tool.limitsAsOf && now - tool.limitsAsOf > 10 * 60000 ? <p className="muted">Limits as of {fmtDuration(now - tool.limitsAsOf)} ago</p> : null}
      {tool.hasTokenData && (
        <>
          <div className="stats">
            <Stat title="Today" totals={tool.today} />
            <Stat title="7 days" totals={tool.week} />
          </div>
          {tool.models.length > 0 && (
            <details className="models">
              <summary>
                Models (7 days) · {tool.models.length}
              </summary>
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Tokens</th>
                  <th>Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {tool.models.map((m) => (
                  <tr key={m.model}>
                    <td>{m.model}</td>
                    <td>{fmtTokens(totalTokens(m.week))}</td>
                    <td>{fmtCost(m.week)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </details>
          )}
        </>
      )}
      {tool.others && tool.others.length > 0 && <OtherAccounts accounts={tool.others} hasTokenData={tool.hasTokenData} now={now} />}
      {tool.hasTokenData && tool.earlier && totalTokens(tool.earlier.today) + totalTokens(tool.earlier.week) > 0 && (
        <p className="muted">
          Earlier, account unknown: {fmtTokens(totalTokens(tool.earlier.today))} today · {fmtTokens(totalTokens(tool.earlier.week))} in 7 days
        </p>
      )}
    </section>
  )
}

export function Overview({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  return (
    <div className="overview">
      {snapshot.tools.map((tool) => (
        <ToolCard key={tool.id} tool={tool} now={now} />
      ))}
      <p className="muted foot">Costs are estimates at API list prices, not what your plan charges.</p>
    </div>
  )
}
