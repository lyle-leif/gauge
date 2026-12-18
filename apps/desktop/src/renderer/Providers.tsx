import { useEffect, useState } from 'react'
import type { AccountInfo, AccountToolId, ToolAccounts } from '../main/account-types'
import type { ProviderInfo } from '../main/providers/types'

const STATUS: Record<ProviderInfo['status'], { text: string; color: string }> = {
  ok: { text: 'Connected', color: '#4fbf6b' },
  'needs-setup': { text: 'Needs setup', color: '#e8b23a' },
  error: { text: 'Error', color: '#e5604d' },
  'not-found': { text: 'Not found on this PC', color: '#8ea39c' },
  off: { text: 'Off', color: '#8ea39c' }
}

type Field = ProviderInfo['settings'][number]

function SettingRow({ provider, field, onChange }: { provider: ProviderInfo; field: Field; onChange: (list: ProviderInfo[]) => void }) {
  const [value, setValue] = useState(field.value ?? '')
  const save = async (next: string) => onChange(await window.gauge.setProviderSetting(provider.id, field.key, next))

  if (field.options) {
    return (
      <label className="setting">
        <span>{field.label}</span>
        <select value={field.value ?? ''} onChange={(e) => void save(e.target.value)}>
          <option value="">Choose…</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <form
      className="setting"
      onSubmit={(e) => {
        e.preventDefault()
        void save(value).then(() => field.secret && setValue(''))
      }}
    >
      <span>{field.label}</span>
      <div className="row">
        <input
          type={field.secret ? 'password' : 'text'}
          autoComplete="off"
          value={value}
          placeholder={field.secret && field.saved ? 'Saved' : field.placeholder}
          onChange={(e) => setValue(e.target.value)}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button disabled={!value && !(field.saved || field.value)}>Save</button>
        {(field.saved || field.value) && (
          <button
            type="button"
            onClick={() => {
              setValue('')
              void save('')
            }}
          >
            Clear
          </button>
        )}
      </div>
      {field.help && <span className="muted">{field.help}</span>}
    </form>
  )
}

const ACCOUNT_TOOLS: readonly string[] = ['claude', 'codex', 'antigravity'] satisfies AccountToolId[]

function AccountRow({ toolId, account, onChange }: { toolId: string; account: AccountInfo; onChange: (list: ToolAccounts[]) => void }) {
  // null means untouched, so a reload never overwrites what is being typed
  const [draft, setDraft] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const prompt = account.active && !account.name
  const value = draft ?? account.name ?? ''
  const close = () => {
    setDraft(null)
    setRenaming(false)
  }

  return (
    <div className={account.hidden ? 'account hidden-account' : 'account'}>
      <div className="row">
        <div className="account-who">
          <span className="account-name">
            <strong className={account.name ? undefined : 'muted'}>{account.name ?? 'Unnamed'}</strong>
            {account.active && <span className="badge">active</span>}
          </span>
          <span className="muted">{[account.email, account.plan].filter(Boolean).join(' · ')}</span>
        </div>
        {!prompt && !renaming && <button onClick={() => setRenaming(true)}>Rename</button>}
        {(!account.active || account.hidden) && (
          <button onClick={async () => onChange(await window.gauge.hideAccount(toolId, account.id, !account.hidden))}>
            {account.hidden ? 'Show' : 'Hide'}
          </button>
        )}
      </div>
      {(prompt || renaming) && (
        <form
          className="setting"
          onSubmit={async (e) => {
            e.preventDefault()
            onChange(await window.gauge.renameAccount(toolId, account.id, value.trim()))
            close()
          }}
        >
          {prompt && <span>Name this account</span>}
          <div className="row">
            <input
              type="text"
              aria-label={`Name for ${account.email}`}
              autoComplete="off"
              autoFocus={renaming}
              maxLength={40}
              value={value}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button disabled={!value.trim() && !account.name}>Save</button>
            {!prompt && (
              <button type="button" onClick={close}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  )
}

function Accounts({ provider, accounts, onChange }: { provider: ProviderInfo; accounts: AccountInfo[]; onChange: (list: ToolAccounts[]) => void }) {
  return (
    <div className="accounts">
      <h3>Accounts</h3>
      {accounts.length === 0 && <p className="muted">No account seen yet. Sign in to {provider.name}, then press ↻.</p>}
      {accounts.map((a) => (
        <AccountRow key={a.id} toolId={provider.id} account={a} onChange={onChange} />
      ))}
      <p className="muted faint">To add another account, sign in to it in {provider.name}; it appears here by itself.</p>
    </div>
  )
}

export function Providers() {
  const [list, setList] = useState<ProviderInfo[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const [accounts, setAccounts] = useState<ToolAccounts[] | null>(null)

  useEffect(() => void window.gauge.listProviders().then(setList), [])

  // Reload accounts whenever the provider list is (re)loaded or a new snapshot arrives.
  useEffect(() => {
    const load = () => void window.gauge.listAccounts().then(setAccounts)
    load()
    return window.gauge.onSnapshot(load)
  }, [list])

  if (!list) return <p className="muted">Checking providers…</p>

  return (
    <div className="overview">
      {list.map((p) => {
        const status = STATUS[p.status]
        const hasAccounts = ACCOUNT_TOOLS.includes(p.id)
        const expandable = hasAccounts || p.settings.length > 0 || p.note || p.file
        return (
          <section key={p.id} className="card">
            <div className="row">
              <button className="plain" onClick={() => setOpen(open === p.id ? null : p.id)} disabled={!expandable} style={{ textAlign: 'left', flex: 1 }}>
                <h2>{p.name}</h2>
                <span className="muted">
                  <i className="dot" style={{ background: status.color }} /> {busy === p.id ? 'Checking…' : status.text}
                  {p.kind === 'addon' && ' · add-on'}
                </span>
              </button>
              <label className="switch" title={p.enabled ? 'Turn off' : 'Turn on'}>
                <input
                  type="checkbox"
                  checked={p.enabled}
                  disabled={busy === p.id}
                  onChange={async (e) => {
                    setBusy(p.id)
                    setList(await window.gauge.setProviderEnabled(p.id, e.target.checked))
                    setBusy(null)
                    if (e.target.checked) setOpen(p.id)
                  }}
                />
                <span />
              </label>
            </div>
            {open === p.id && (
              <div>
                {p.note && <p className={p.status === 'ok' ? 'muted' : 'note'}>{p.note}</p>}
                {p.file && (
                  <p className="muted">
                    File: {p.file}. {!p.enabled && 'It only runs once you switch it on, so only do that for files you trust.'}
                  </p>
                )}
                {p.settings.map((field) => (
                  <SettingRow key={`${field.key}:${field.saved}:${field.value}`} provider={p} field={field} onChange={setList} />
                ))}
                {hasAccounts && accounts && (
                  <Accounts provider={p} accounts={accounts.find((t) => t.toolId === p.id)?.accounts ?? []} onChange={setAccounts} />
                )}
              </div>
            )}
          </section>
        )
      })}
      <div className="actions-row">
        <button onClick={() => void window.gauge.openAddonsFolder()}>Open add-ons folder</button>
      </div>
      <p className="muted foot">Add-ons are .mjs files in that folder. Copy example-provider.mjs to start.</p>
    </div>
  )
}
