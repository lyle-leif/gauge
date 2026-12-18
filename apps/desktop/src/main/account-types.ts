export type AccountToolId = 'claude' | 'codex' | 'antigravity'

/** What the Providers screen gets. `id` is an opaque stand-in for the account key. */
export interface AccountInfo {
  id: string
  /** null until the user names it */
  name: string | null
  email: string
  plan: string | null
  active: boolean
  hidden: boolean
}

export interface ToolAccounts {
  toolId: AccountToolId
  accounts: AccountInfo[]
}
