import { z } from 'zod'
import { createConcurrencyGate, type ConcurrencyGate } from '../lib/concurrencyGate.ts'
import { HttpError } from '../lib/httpError.ts'
import type { Logger } from '../lib/logger.ts'
import { CHAT_USER, type ChatConfig } from './config.ts'
import type { ChatRequest } from './schemas.ts'

/** Shorter than the time the API gives a whole request (`REQUEST_TIMEOUT_MS`). */
export const CHAT_TIMEOUT_MS = 22_000

/** What the last step of the workflow returns. A longer text is not an answer anybody would read. */
const answerSchema = z.object({ output: z.string().trim().min(1).max(8000) })

export interface ChatService {
  /** The assistant's answer, as plain text. */
  reply(request: ChatRequest): Promise<string>
}

const unavailable = () =>
  new HttpError(503, 'chat_unavailable', 'The assistant is not available right now')

/**
 * Passes a message to the assistant in n8n and returns its answer. The address and the password stay
 * here: the browser only ever talks to this API. Whatever goes wrong there is one answer to the
 * visitor, `503 chat_unavailable`; the log says which kind of failure it was, and never what was
 * written in the chat.
 */
export function createChatService({
  config,
  logger,
  timeoutMs = CHAT_TIMEOUT_MS,
  // A few conversations at once, so a burst cannot tie up the small server that runs n8n.
  gate = createConcurrencyGate({ maxConcurrent: 4, maxQueued: 0, retryAfterSeconds: 10 }),
}: {
  config: ChatConfig
  logger: Logger
  timeoutMs?: number
  gate?: ConcurrencyGate
}): ChatService {
  const authorization = `Basic ${Buffer.from(`${CHAT_USER}:${config.password}`).toString('base64')}`

  async function ask({ message, sessionId }: ChatRequest): Promise<string> {
    let status: number
    let body: unknown
    try {
      const response = await fetch(config.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify({ action: 'sendMessage', sessionId, chatInput: message }),
        // Following a redirect could take the password to another address.
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      status = response.status
      body = await response.json().catch((error: unknown) => {
        // Not JSON is an answer we cannot use; running out of time while reading is a timeout.
        if (error instanceof SyntaxError) return null
        throw error
      })
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      logger.warn?.('chat failed', { reason: timedOut ? 'timeout' : 'unreachable' })
      throw unavailable()
    }

    if (status !== 200) {
      logger.warn?.('chat failed', { reason: 'refused', status })
      throw unavailable()
    }
    const answer = answerSchema.safeParse(body)
    if (!answer.success) {
      logger.warn?.('chat failed', { reason: 'unexpected answer' })
      throw unavailable()
    }
    return answer.data.output
  }

  return { reply: (request) => gate.run(() => ask(request)) }
}
