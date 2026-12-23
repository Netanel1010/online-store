import { z } from 'zod'
import { apiUrl } from '@/lib/api'
import type { FeedbackReason } from './feedbackReasons'

export type ChatFailure =
  /** Too many messages from this address. `minutes` is how long to wait, when the API says. */
  { reason: 'too-many'; minutes?: number } | { reason: 'unavailable' }

export type ChatOutcome =
  /** `canRate`: the API has somewhere to keep a rating of this answer. */
  { ok: true; reply: string; canRate: boolean } | ({ ok: false } & ChatFailure)

const replySchema = z.object({ reply: z.string().min(1), canRate: z.boolean().default(false) })

/** Longer than the API takes to give up (25 seconds), so its answer is the one that is shown. */
const TIMEOUT_MS = 30_000
const RATING_TIMEOUT_MS = 12_000

/**
 * Sends one message to the assistant, through the store's API. It is never repeated by itself: a
 * message that got lost on the way back would then be asked, and counted, twice.
 */
export async function sendChatMessage(
  input: { message: string; sessionId: string },
  signal: AbortSignal,
): Promise<ChatOutcome> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, TIMEOUT_MS)
  signal.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetch(apiUrl('/api/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: controller.signal,
    })
    if (response.status === 429) {
      const seconds = Number(response.headers.get('Retry-After'))
      return seconds > 0
        ? { ok: false, reason: 'too-many', minutes: Math.ceil(seconds / 60) }
        : { ok: false, reason: 'too-many' }
    }
    if (!response.ok) return { ok: false, reason: 'unavailable' }
    const parsed = replySchema.safeParse(await response.json())
    return parsed.success ? { ok: true, ...parsed.data } : { ok: false, reason: 'unavailable' }
  } catch {
    return { ok: false, reason: 'unavailable' }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

export interface AnswerRating {
  /** One id for one answer: sending it again replaces the rating. */
  id: string
  rating: 'up' | 'down'
  reason?: FeedbackReason
  question: string
  answer: string
}

/** Sends a rating of an answer, and says whether it was kept. */
export async function sendRating(rating: AnswerRating): Promise<boolean> {
  try {
    const response = await fetch(apiUrl('/api/chat/feedback'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rating),
      signal: AbortSignal.timeout(RATING_TIMEOUT_MS),
    })
    return response.ok
  } catch {
    return false
  }
}
