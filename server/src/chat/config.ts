/** Where the assistant answers (an n8n chat address) and the password of that address. */
export interface ChatConfig {
  url: string
  /** Never log it or put it in a response. */
  password: string
  /** Where ratings of answers are kept, behind the same password. Without it answers are not rated. */
  feedbackUrl?: string
}

/** The user name of the address in n8n: a fixed name, so there is one secret to set and not two. */
export const CHAT_USER = 'store'

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1'

/** The address, or null for one that the password must not be sent to. */
function safeAddress(text: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null
  // The password goes with every request, so it only travels encrypted (or inside this computer).
  const encrypted =
    url?.protocol === 'https:' || (url?.protocol === 'http:' && isLocal(url.hostname))
  return url && encrypted && !url.username && !url.password ? url.href : null
}

/**
 * Reads `CHAT_URL` and `CHAT_PASSWORD`. The chat is an extra: a missing or wrong setting switches it
 * off and says why in `problem`, and never stops the API, because the store has to keep selling
 * without it. The reason names the setting and never repeats its value. In the same way, a wrong
 * `CHAT_FEEDBACK_URL` only leaves the answers without a rating.
 */
export function readChatConfig(env: {
  CHAT_URL?: string
  CHAT_PASSWORD?: string
  CHAT_FEEDBACK_URL?: string
}): {
  chat: ChatConfig | null
  problem?: string
} {
  const url = env.CHAT_URL?.trim() ?? ''
  const password = env.CHAT_PASSWORD?.trim() ?? ''
  if (!url && !password) return { chat: null }
  if (!url || !password) {
    return { chat: null, problem: 'CHAT_URL and CHAT_PASSWORD must both be set' }
  }

  const address = safeAddress(url)
  if (!address) {
    return { chat: null, problem: 'CHAT_URL must be an https address without a user or password' }
  }
  if (!/^[\x21-\x7e]{20,200}$/.test(password)) {
    return {
      chat: null,
      problem: 'CHAT_PASSWORD must be 20 to 200 English letters, digits or signs, without spaces',
    }
  }
  const chat = { url: address, password }
  const feedback = env.CHAT_FEEDBACK_URL?.trim() ?? ''
  if (!feedback) return { chat }
  const feedbackUrl = safeAddress(feedback)
  return feedbackUrl
    ? { chat: { ...chat, feedbackUrl } }
    : { chat, problem: 'CHAT_FEEDBACK_URL must be an https address without a user or password' }
}
