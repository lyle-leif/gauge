// Who is signed in to each tool, from what the tool already keeps on this PC.
// Read only: no token is ever stored, logged or returned.
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Identity {
  key: string
  email: string
  plan?: string | null
  /** when this login happened, if the tool records it */
  loginAt?: number
  /** when the login file last changed, an upper bound for when a switch happened */
  changedAt?: number
}

const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
const modified = (file: string) => stat(file).then((s) => s.mtimeMs, () => undefined)

/** Claude keeps .claude.json in the home folder, or inside CLAUDE_CONFIG_DIR when that is set. */
const claudeProfile = () => join(process.env.CLAUDE_CONFIG_DIR ?? homedir(), '.claude.json')

/** `login` is what .credentials.json says about the login that limits are read with. */
export async function claudeIdentity(
  login: { accountUuid?: string; organizationUuid?: string } | undefined,
  credentialsFile: string
): Promise<Identity | null> {
  // JSON.parse keeps the last of duplicate keys, which this file can have
  const profile = await readJson(claudeProfile()).then((j) => j.oauthAccount, () => undefined)
  const uuid = login?.accountUuid ?? profile?.accountUuid
  if (typeof uuid !== 'string' || !uuid) return null
  const same = profile?.accountUuid === uuid
  // one person's personal plan and team seat have separate limits
  const org = login?.organizationUuid ?? (same ? profile.organizationUuid : undefined)
  const email = same && typeof profile.emailAddress === 'string' ? profile.emailAddress : ''
  return { key: org ? `${uuid}:${org}` : uuid, email, changedAt: await modified(credentialsFile) }
}

export async function codexIdentity(codexHome: string): Promise<Identity | null> {
  const file = join(codexHome, 'auth.json')
  try {
    const auth = await readJson(file)
    const changedAt = await modified(file)
    const idToken: unknown = auth.tokens?.id_token
    // in API key mode, tokens left over from an earlier ChatGPT login are not in use
    if (/^api_?key$/i.test(auth.auth_mode ?? '') || typeof idToken !== 'string') {
      return auth.OPENAI_API_KEY ? { key: 'api-key', email: '', plan: 'API key', changedAt } : null
    }
    // only the claims are read; nothing relies on the token being genuine
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'))
    const openai = claims['https://api.openai.com/auth'] ?? {}
    const key = auth.tokens.account_id ?? openai.chatgpt_account_id
    if (typeof key !== 'string' || !key) return null
    return {
      // two people in one workspace share the account id
      key: openai.chatgpt_user_id ? `${key}:${openai.chatgpt_user_id}` : key,
      email: typeof claims.email === 'string' ? claims.email : '',
      plan: openai.chatgpt_plan_type ?? null,
      loginAt: typeof claims.auth_time === 'number' ? claims.auth_time * 1000 : undefined,
      changedAt
    }
  } catch {
    return null
  }
}

/** From the body of the language server's GetUserStatus. */
export function antigravityIdentity(body: unknown): Identity | null {
  const user = (body as { userStatus?: { email?: unknown; userTier?: { name?: unknown } } } | null)?.userStatus
  if (typeof user?.email !== 'string' || !user.email) return null
  const tier = user.userTier?.name
  return { key: user.email.toLowerCase(), email: user.email, plan: typeof tier === 'string' ? tier.slice(0, 40) : null }
}
