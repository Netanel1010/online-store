import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthStore } from '@/features/auth/authStore'
import { sendChatMessage, type ChatFailure } from './chatService'

export interface ChatMessage {
  id: number
  from: 'visitor' | 'assistant'
  text: string
  /** Only on an answer that can be rated. */
  rate?: { id: string; question: string }
}

/**
 * One conversation with the assistant. It is kept in memory only: a reload starts a new one, and
 * nothing that was written stays in the browser. It also starts over when the account that was
 * signed in changes, so the next person at the computer does not read it.
 */
export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [waiting, setWaiting] = useState(false)
  const [failure, setFailure] = useState<(ChatFailure & { text: string }) | null>(null)
  const sessionId = useRef<string | null>(null)
  const current = useRef<AbortController | null>(null)
  const nextId = useRef(1)

  const ask = useCallback(async (text: string) => {
    if (current.current) return
    const controller = new AbortController()
    current.current = controller
    sessionId.current ??= crypto.randomUUID()
    setFailure(null)
    setWaiting(true)
    const outcome = await sendChatMessage(
      { message: text, sessionId: sessionId.current },
      controller.signal,
    )
    // The conversation was started over meanwhile: this answer belongs to the old one.
    if (current.current !== controller) return
    current.current = null
    setWaiting(false)
    if (outcome.ok) {
      const reply: ChatMessage = {
        id: nextId.current++,
        from: 'assistant',
        text: outcome.reply,
        ...(outcome.canRate && { rate: { id: crypto.randomUUID(), question: text } }),
      }
      setMessages((list) => [...list, reply])
    } else setFailure({ ...outcome, text })
  }, [])

  const send = useCallback(
    (text: string) => {
      if (current.current) return
      const message: ChatMessage = { id: nextId.current++, from: 'visitor', text }
      setMessages((list) => [...list, message])
      void ask(text)
    },
    [ask],
  )

  const reset = useCallback(() => {
    current.current?.abort()
    current.current = null
    sessionId.current = null
    setMessages([])
    setWaiting(false)
    setFailure(null)
  }, [])

  useEffect(
    () =>
      useAuthStore.subscribe((state, previous) => {
        if (previous.user && state.user?.id !== previous.user.id) reset()
      }),
    [reset],
  )
  useEffect(
    () => () => {
      current.current?.abort()
      current.current = null
    },
    [],
  )

  return {
    messages,
    waiting,
    failure,
    send,
    /** Asks again about the message that got no answer, without writing it twice. */
    retry: useCallback(() => failure && void ask(failure.text), [ask, failure]),
    reset,
  }
}
