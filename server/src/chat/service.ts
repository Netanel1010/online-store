import { z } from 'zod'
import { CHAT_ANSWER_MAX_LENGTH } from '../../../src/features/chat/limits.ts'
import { createConcurrencyGate, type ConcurrencyGate } from '../lib/concurrencyGate.ts'
import { HttpError } from '../lib/httpError.ts'
import type { Logger } from '../lib/logger.ts'
import { CHAT_USER, type ChatConfig } from './config.ts'
import { hideContactDetails } from './hideContactDetails.ts'
import type { ChatFeedback, ChatRequest } from './schemas.ts'

/** Shorter than the time the API gives a whole request (`REQUEST_TIMEOUT_MS`). */
export const CHAT_TIMEOUT_MS = 22_000
/** Writing one row takes a moment; nobody waits longer for it. */
const FEEDBACK_TIMEOUT_MS = 8_000

/** What the last step of the workflow returns. A longer text is not an answer anybody would read. */
const answerSchema = z.object({ output: z.string().trim().min(1).max(CHAT_ANSWER_MAX_LENGTH) })
/** The last step of the feedback workflow says that the row was written. */
const savedSchema = z.object({ saved: z.literal(true) })

/** Not JSON is an answer we cannot use; running out of time while reading is a timeout. */
const readJson = (response: Response): Promise<unknown> =>
  response.json().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null
    throw error
  })

export interface ChatService {
  /** The assistant's answer, as plain text. */
  reply(request: ChatRequest): Promise<string>
  /** Keeps a visitor's rating of an answer. Null when there is nowhere to keep it. */
  saveFeedback: ((feedback: ChatFeedback) => Promise<void>) | null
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
  feedbackGate = createConcurrencyGate({ maxConcurrent: 4, maxQueued: 10 }),
}: {
  config: ChatConfig
  logger: Logger
  timeoutMs?: number
  gate?: ConcurrencyGate
  feedbackGate?: ConcurrencyGate
}): ChatService {
  const authorization = `Basic ${Buffer.from(`${CHAT_USER}:${config.password}`).toString('base64')}`

  /** Sends JSON to n8n. `read` turns what came back into the result, or null when it is no use. */
  async function post<T>(
    log: string,
    url: string,
    body: unknown,
    timeout: number,
    read: (response: Response) => Promise<T | null>,
  ): Promise<T> {
    let result: T | null
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify(body),
        // Following a redirect could take the password to another address.
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      })
      if (response.status !== 200) {
        await response.body?.cancel()
        logger.warn?.(log, { reason: 'refused', status: response.status })
        throw unavailable()
      }
      result = await read(response)
    } catch (error) {
      if (error instanceof HttpError) throw error
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      logger.warn?.(log, { reason: timedOut ? 'timeout' : 'unreachable' })
      throw unavailable()
    }
    if (result === null) {
      logger.warn?.(log, { reason: 'unexpected answer' })
      throw unavailable()
    }
    return result
  }

  const ask = ({ message, sessionId }: ChatRequest) =>
    post(
      'chat failed',
      config.url,
      { action: 'sendMessage', sessionId, chatInput: message },
      timeoutMs,
      async (response) => answerSchema.safeParse(await readJson(response)).data?.output ?? null,
    )

  const { feedbackUrl } = config
  const saveFeedback = (feedback: ChatFeedback) =>
    post(
      'chat feedback failed',
      feedbackUrl!,
      {
        ...feedback,
        question: hideContactDetails(feedback.question),
        answer: hideContactDetails(feedback.answer),
      },
      Math.min(timeoutMs, FEEDBACK_TIMEOUT_MS),
      async (response) => savedSchema.safeParse(await readJson(response)).data ?? null,
    ).then(() => {})

  return {
    reply: (request) => gate.run(() => ask(request)),
    saveFeedback: feedbackUrl ? (feedback) => feedbackGate.run(() => saveFeedback(feedback)) : null,
  }
}
