import { anthropicApi, openaiApi, openrouter } from './apiKeys'
import { antigravity, claude, codex } from './builtin'
import { copilot } from './copilot'
import { cursor } from './cursor'
import { ollama } from './ollama'
import type { Provider } from './types'

/** Order here is the order of the cards. */
export const builtins: Provider[] = [claude, codex, antigravity, cursor, copilot, ollama, openrouter, openaiApi, anthropicApi]
