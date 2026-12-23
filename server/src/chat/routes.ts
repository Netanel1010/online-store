import { Router } from 'express'
import { HttpError } from '../lib/httpError.ts'
import { createRateLimiter, type RateLimitOptions } from '../middleware/rateLimit.ts'
import { parseChatBody, parseFeedbackBody } from './schemas.ts'
import type { ChatService } from './service.ts'

/** Enough for a real conversation, and small next to the free daily quota of the language model. */
export const CHAT_RATE_LIMIT: RateLimitOptions = { max: 20, windowMs: 60 * 60 * 1000 }

/** An answer takes one or two of these (the rating, then the reason), and a change of mind one more. */
export const FEEDBACK_RATE_LIMIT: RateLimitOptions = { max: 60, windowMs: 60 * 60 * 1000 }

/** `service` is null when no assistant is configured: the route exists and says so. */
export function createChatRouter(
  service: ChatService | null,
  limit: RateLimitOptions | null = CHAT_RATE_LIMIT,
  feedbackLimit: RateLimitOptions | null = FEEDBACK_RATE_LIMIT,
) {
  const router = Router()
  const limiter = limit ? [createRateLimiter(limit)] : []
  const feedbackLimiter = feedbackLimit ? [createRateLimiter(feedbackLimit)] : []

  router.post('/', ...limiter, async (req, res) => {
    if (!service) throw new HttpError(503, 'chat_unavailable', 'No assistant is configured')
    const reply = await service.reply(parseChatBody(req.body))
    res.set('Cache-Control', 'no-store').json({ reply, canRate: Boolean(service.saveFeedback) })
  })

  router.post('/feedback', ...feedbackLimiter, async (req, res) => {
    if (!service?.saveFeedback) {
      throw new HttpError(503, 'chat_unavailable', 'Ratings are not kept')
    }
    await service.saveFeedback(parseFeedbackBody(req.body))
    res.set('Cache-Control', 'no-store').status(204).end()
  })

  return router
}
