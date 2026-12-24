import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ASSISTANT_NAME } from './assistantName'
import { ChatProducts } from './ChatProducts'
import { readReply, type ReplyPart } from './replyParts'

const MS_PER_CHARACTER = 9
/** A long answer is written faster: it is already here, and nobody should wait for it. */
const LONGEST_MS = 1_100

const bubbleClass = 'w-fit max-w-[92%] rounded-[1.25rem] rounded-es-md bg-(--chat-soft) px-3.5 py-2'

/** The bubble of the assistant, on the side opposite to what the visitor wrote. */
export function AssistantBubble({ children }: { children: ReactNode }) {
  return <div className={bubbleClass}>{children}</div>
}

/** Who wrote the message under it. */
export function Writer({ children }: { children: ReactNode }) {
  return <p className="mb-1 px-1 text-xs font-semibold text-(--chat-muted)">{children}</p>
}

/** How much of the text is written, in characters and up to the end of a word. */
function useWriting(text: string, animate: boolean): number {
  const [length, setLength] = useState(animate ? 0 : text.length)
  useEffect(() => {
    if (!animate) return
    const duration = Math.min(LONGEST_MS, text.length * MS_PER_CHARACTER)
    let start: number | undefined
    let frame = requestAnimationFrame(function write(now) {
      start ??= now
      const reached = Math.ceil((text.length * (now - start)) / duration)
      const rest = text.slice(reached).search(/\s/)
      const done = reached >= text.length || rest === -1
      setLength(done ? text.length : reached + rest)
      if (!done) frame = requestAnimationFrame(write)
    })
    return () => cancelAnimationFrame(frame)
  }, [text, animate])
  return length
}

function firstCharacters(parts: ReplyPart[], length: number): ReplyPart[] {
  let left = length
  return parts.flatMap((part) => {
    const text = part.text.slice(0, left)
    left -= text.length
    return text ? [{ ...part, text }] : []
  })
}

interface ChatReplyProps {
  text: string
  /** Whether to write it word by word. Only what this says when the answer comes counts. */
  animate: boolean
  onFollow: () => void
  /** The answer became longer. */
  onGrow: () => void
  /** What belongs under a complete answer. */
  children?: ReactNode
}

export function ChatReply({ text, animate, onFollow, onGrow, children }: ChatReplyProps) {
  const { parts, productIds } = useMemo(() => readReply(text), [text])
  const whole = parts.map((part) => part.text).join('')
  const [animated] = useState(animate)
  const written = useWriting(whole, animated)
  const done = written >= whole.length
  useLayoutEffect(onGrow, [written, onGrow])

  if (!done) {
    // Hidden from a screen reader, which reads the complete answer once, when it takes its place.
    return (
      <div aria-hidden="true">
        <Writer>{ASSISTANT_NAME}</Writer>
        {written > 0 && (
          <AssistantBubble>
            <p className="leading-relaxed break-words whitespace-pre-wrap">
              {firstCharacters(parts, written).map((part, index) => (
                <span key={index} className={'to' in part ? linkClass : undefined}>
                  {part.text}
                </span>
              ))}
            </p>
          </AssistantBubble>
        )}
      </div>
    )
  }
  return (
    <>
      <Writer>{ASSISTANT_NAME}</Writer>
      <div className="space-y-2">
        {parts.length > 0 && (
          <AssistantBubble>
            <p className="leading-relaxed break-words whitespace-pre-wrap">
              {parts.map((part, index) =>
                'to' in part ? (
                  <Link key={index} to={part.to} onClick={onFollow} className={linkClass}>
                    {part.text}
                  </Link>
                ) : (
                  part.text
                ),
              )}
            </p>
          </AssistantBubble>
        )}
        {productIds.length > 0 && <ChatProducts ids={productIds} onFollow={onFollow} />}
      </div>
      {children}
    </>
  )
}

const linkClass = 'rounded font-medium text-(--chat-accent) underline underline-offset-4'
