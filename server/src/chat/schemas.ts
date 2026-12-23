import { z } from 'zod'
import {
  CHAT_ANSWER_MAX_LENGTH,
  CHAT_MESSAGE_MAX_LENGTH,
} from '../../../src/features/chat/limits.ts'
import { FEEDBACK_REASONS } from '../../../src/features/chat/feedbackReasons.ts'
import { HttpError } from '../lib/httpError.ts'

const chatBodySchema = z.strictObject({
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
  // A random id that the page makes for one conversation. Nobody can guess another visitor's.
  sessionId: z.uuidv4(),
})

export type ChatRequest = z.infer<typeof chatBodySchema>

const feedbackBodySchema = z
  .strictObject({
    // A random id that the page makes for one answer: rating it again replaces the first rating.
    id: z.uuidv4(),
    rating: z.enum(['up', 'down']),
    reason: z.enum(FEEDBACK_REASONS).optional(),
    question: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
    answer: z.string().trim().min(1).max(CHAT_ANSWER_MAX_LENGTH),
  })
  .refine(({ rating, reason }) => rating === 'down' || reason === undefined)

export type ChatFeedback = z.infer<typeof feedbackBodySchema>

export function parseFeedbackBody(body: unknown): ChatFeedback {
  const result = feedbackBodySchema.safeParse(body)
  if (!result.success) {
    throw new HttpError(
      400,
      'invalid_input',
      'Send "id" (a UUID), "rating" (up or down), "question" and "answer", and "reason" only with down',
    )
  }
  return result.data
}

export function parseChatBody(body: unknown): ChatRequest {
  const result = chatBodySchema.safeParse(body)
  if (!result.success) {
    throw new HttpError(
      400,
      'invalid_input',
      `Send "message" (1 to ${CHAT_MESSAGE_MAX_LENGTH} characters) and "sessionId" (a UUID)`,
    )
  }
  return result.data
}
