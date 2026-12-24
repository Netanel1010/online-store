import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ThumbIcon } from '@/components/icons'
import { sendRating, type AnswerRating } from './chatService'
import { FEEDBACK_REASONS, type FeedbackReason } from './feedbackReasons'

const REASON_LABELS: Record<FeedbackReason, string> = {
  wrong: 'לא נכון',
  unanswered: 'לא ענה על השאלה',
  unsuitable: 'לא התאים לי',
}

type Choice = Pick<AnswerRating, 'rating' | 'reason'>

/** Two thumbs under an answer, and after a thumb down three reasons to choose from. */
export function ChatRating({
  id,
  question,
  answer,
  children,
}: Omit<AnswerRating, 'rating' | 'reason'> & {
  /** More buttons for the row of the thumbs. */
  children?: ReactNode
}) {
  const [choice, setChoice] = useState<Choice | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const queue = useRef(Promise.resolve(true))
  const moreRef = useRef<HTMLDivElement>(null)
  const statusRef = useRef<HTMLParagraphElement>(null)
  const askWhy = choice?.rating === 'down' && !choice.reason

  // What a press adds under the thumbs can be below the end of the conversation.
  useEffect(() => {
    if (choice || failed) moreRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [choice, failed])

  const choose = async (next: Choice) => {
    const turn = ++latest.current
    const before = choice
    setFailed(false)
    setChoice(next)
    // The button that was pressed is about to go away.
    if (next.reason) statusRef.current?.focus()
    // One after the other: two at once could be kept in the wrong order.
    queue.current = queue.current.then(() => sendRating({ id, question, answer, ...next }))
    const kept = await queue.current
    if (kept || turn !== latest.current) return
    setChoice(before)
    setFailed(true)
  }

  return (
    <div className="mt-1">
      <div className="-ms-2.5 flex">
        <Thumb
          label="התשובה עזרה"
          pressed={choice?.rating === 'up'}
          onPress={() => void choose({ rating: 'up' })}
        />
        <Thumb
          down
          label="התשובה לא עזרה"
          pressed={choice?.rating === 'down'}
          onPress={() => void choose({ rating: 'down' })}
        />
        {children}
      </div>
      <div ref={moreRef}>
        <p
          ref={statusRef}
          tabIndex={-1}
          className="text-[0.8125rem] text-(--chat-muted) outline-none"
        >
          {failed
            ? 'הדירוג לא נשמר. אפשר לנסות שוב.'
            : askWhy
              ? 'מה לא היה טוב? (לא חובה)'
              : choice && 'תודה!'}
        </p>
        {askWhy && (
          <ul className="flex flex-wrap gap-2 pt-1.5" aria-label="מה לא היה טוב?">
            {FEEDBACK_REASONS.map((reason) => (
              <li key={reason}>
                <button
                  type="button"
                  onClick={() => void choose({ rating: 'down', reason })}
                  className="min-h-11 rounded-[1.375rem] bg-(--chat-chip) px-3.5 text-[0.8125rem] font-semibold text-(--chat-chip-text) transition-[background-color,scale] hover:bg-(--chat-soft-hover) motion-safe:active:scale-[0.97]"
                >
                  {REASON_LABELS[reason]}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Thumb(props: { label: string; pressed: boolean; down?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      onClick={() => !props.pressed && props.onPress()}
      className="inline-flex size-11 items-center justify-center rounded-xl text-(--chat-muted) transition-[background-color,color,scale] hover:bg-(--chat-soft) hover:text-(--chat-text) aria-pressed:text-(--chat-accent) motion-safe:active:scale-95"
    >
      <ThumbIcon
        className={`size-4.5 ${props.down ? 'rotate-180' : ''}`}
        fill={props.pressed ? 'currentColor' : 'none'}
        fillOpacity={0.25}
      />
    </button>
  )
}
