import { z } from 'zod'
import { CHAT_MESSAGE_MAX_LENGTH } from '../../../src/features/chat/limits.ts'
import { HttpError } from '../lib/httpError.ts'

const chatBodySchema = z.strictObject({
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
  // A random id that the page makes for one conversation. Nobody can guess another visitor's.
  sessionId: z.uuidv4(),
})

export type ChatRequest = z.infer<typeof chatBodySchema>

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
