import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router'
import { paths } from '@/app/paths'
import { CloseIcon, MoonIcon, RestartIcon, SendIcon, SunIcon } from '@/components/icons'
import { INFO_PAGES } from '@/lib/infoPages'
import './chat.css'
import { AssistantFigure } from './AssistantFigure'
import { ASSISTANT_NAME } from './assistantName'
import { ChatProducts } from './ChatProducts'
import { ChatRating } from './ChatRating'
import type { ChatFailure } from './chatService'
import { CHAT_MESSAGE_MAX_LENGTH } from './limits'
import { readReply } from './replyParts'
import { useAboveKeyboard } from './useAboveKeyboard'
import { useChat } from './useChat'
import { useCloseOutside } from './useCloseOutside'
import type { ChatTheme } from './useChatTheme'

const SUGGESTIONS = [
  'איזה כרטיס מסך מתאים לי?',
  'איך יודעים שהחלקים מתאימים?',
  'מה לבדוק לפני שבונים מחשב?',
]

/** How long the assistant may write before the visitor is told that it is still at it. */
const LONG_WAIT_MS = 7_000
/** From here on the visitor sees how much room is left. */
const COUNT_FROM = CHAT_MESSAGE_MAX_LENGTH - 100

const matches = (query: string) => window.matchMedia?.(query).matches ?? false
/** The window covers most of a screen this narrow, and so a page that opens behind it. */
const isNarrow = () => matches('(max-width: 639px)')
/** Focusing a field here brings up a keyboard that hides half of what there is to read. */
const isTouch = () => matches('(pointer: coarse)')

function failureText(failure: ChatFailure): string {
  if (failure.reason === 'unavailable') {
    return 'הצ׳אט לא זמין כרגע. החנות עצמה ממשיכה לעבוד כרגיל.'
  }
  const { minutes } = failure
  if (!minutes) return 'נשלחו הרבה הודעות. אפשר להמשיך מאוחר יותר.'
  return minutes === 1
    ? 'נשלחו הרבה הודעות. אפשר להמשיך בעוד דקה.'
    : `נשלחו הרבה הודעות. אפשר להמשיך בעוד ${minutes} דקות.`
}

interface ChatPanelProps {
  open: boolean
  theme: ChatTheme
  onToggleTheme: () => void
  onClose: () => void
  /** How many answers the conversation holds, so the button can say that one came while closed. */
  onAnswers: (count: number) => void
}

/**
 * The chat window, on the native <dialog>. It floats over a corner of the page, on a phone too, and is
 * not modal: the page around it can still be read, scrolled and used.
 */
export function ChatPanel({ open, theme, onToggleTheme, onClose, onAnswers }: ChatPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState('')
  const { messages, waiting, failure, send, retry, reset } = useChat()
  const answers = messages.filter((message) => message.from === 'assistant').length

  useAboveKeyboard(dialogRef, open)
  useCloseOutside(dialogRef, open, isNarrow, onClose)
  useEffect(() => onAnswers(answers), [answers, onAnswers])

  const focusStart = () => (isTouch() ? dialogRef : inputRef).current?.focus()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.show()
      focusStart()
    } else if (!open && dialog.open) dialog.close()
  }, [open])

  // A new answer is read from its first line, so that is what comes into view, however long it is.
  // Anything else (what the visitor wrote, a failure) is short: the end of the conversation.
  useEffect(() => {
    const log = logRef.current
    if (!log) return
    const last = log.querySelector<HTMLElement>('[data-message]:last-of-type')
    if (messages.length === 0) {
      log.scrollTop = 0
      return
    }
    const answered = !waiting && !failure && messages.at(-1)?.from === 'assistant'
    log.scrollTop = answered && last ? last.offsetTop - 12 : log.scrollHeight
  }, [messages, waiting, failure, open])

  const submit = (text: string) => {
    const message = text.trim()
    if (message === '' || waiting) return
    send(message)
    setDraft('')
    focusStart()
  }
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    submit(draft)
  }
  const onInputKey = (event: KeyboardEvent) => {
    // Enter that confirms a word in an input method (Japanese, for example) is not a send.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit(draft)
  }
  const onFollow = () => {
    if (isNarrow()) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      data-theme={theme}
      aria-labelledby="chat-title"
      onClose={onClose}
      onKeyDown={(event) => {
        // The browser does this only for a modal dialog.
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="chat-window fixed inset-auto start-2.5 end-2.5 bottom-[calc(0.625rem+var(--keyboard,0px))] z-40 m-0 h-[min(35rem,70dvh)] max-h-[calc(100dvh-7rem-var(--keyboard,0px))] w-auto max-w-none origin-bottom-right overflow-visible rounded-[1.75rem] bg-(--chat-bg) p-0 text-(--chat-text) transition-[opacity,scale,translate,background-color] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] focus:outline-none sm:end-auto sm:start-5 sm:bottom-5 sm:h-[min(39rem,calc(100dvh-9rem))] sm:w-101 motion-safe:starting:open:translate-y-3.5 motion-safe:starting:open:scale-92 motion-safe:starting:open:opacity-0"
    >
      <AssistantFigure
        active={open}
        mood={waiting ? 'thinking' : failure ? 'idle' : 'happy'}
        theme={theme}
        draft={draft}
        inputRef={inputRef}
      />
      <div className="flex h-full flex-col">
        {/* The title and the buttons share what the figure leaves of the width. */}
        <div className="chat-header flex flex-col pe-2 pt-1.5 pb-1">
          <div className="order-2 leading-tight">
            <h2 id="chat-title" className="text-xl leading-6 font-bold sm:text-[1.375rem]">
              {ASSISTANT_NAME}
            </h2>
            <p className="text-[0.8125rem] text-(--chat-muted)">
              עוזר ה-AI של <span dir="ltr">N.M.S</span>
            </p>
          </div>
          <div className="flex justify-end">
            {messages.length > 0 && (
              <HeaderButton
                label="שיחה חדשה"
                onClick={() => {
                  reset()
                  focusStart()
                }}
              >
                <RestartIcon className="size-5" />
              </HeaderButton>
            )}
            <HeaderButton
              label={theme === 'dark' ? 'מעבר לחלון בהיר' : 'מעבר לחלון כהה'}
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? <SunIcon className="size-5" /> : <MoonIcon className="size-5" />}
            </HeaderButton>
            <HeaderButton label="סגירת הצ׳אט" onClick={onClose}>
              <CloseIcon />
            </HeaderButton>
          </div>
        </div>

        <div
          ref={logRef}
          role="log"
          aria-label="השיחה"
          tabIndex={0}
          className="relative flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3 text-[0.9375rem] [scrollbar-color:var(--chat-edge)_transparent] [scrollbar-width:thin] focus-visible:-outline-offset-2"
        >
          <div className="leading-relaxed">
            <p className="mb-1.5 text-2xl leading-tight font-bold tracking-tight text-(--chat-accent) sm:text-[1.625rem]">
              היי! מה בונים היום?
            </p>
            <p className="text-balance text-(--chat-muted)">
              אני עוזר לבחור רכיבים, להשוות מחירים ולבדוק מה מתאים למה.
            </p>
          </div>
          {messages.length === 0 && (
            <ul className="flex flex-wrap gap-2 pt-0.5" aria-label="שאלות לדוגמה">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion}>
                  <button
                    type="button"
                    onClick={() => submit(suggestion)}
                    className="min-h-11 rounded-[1.375rem] bg-(--chat-chip) px-4 py-2 text-start font-semibold text-(--chat-chip-text) transition-[background-color,scale] hover:bg-(--chat-soft-hover) motion-safe:active:scale-[0.97]"
                  >
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {messages.map((message) =>
            message.from === 'visitor' ? (
              <div key={message.id} data-message className="motion-safe:animate-chat-in">
                <p className="ms-auto w-fit max-w-[84%] rounded-[1.25rem] rounded-ee-md bg-(--chat-accent) px-3.5 py-2 leading-relaxed break-words whitespace-pre-wrap text-(--chat-on-accent)">
                  <span className="sr-only">אתם: </span>
                  {message.text}
                </p>
              </div>
            ) : (
              <div key={message.id} data-message className="motion-safe:animate-chat-in">
                <Reply text={message.text} onFollow={onFollow} />
                {message.rate && <ChatRating {...message.rate} answer={message.text} />}
              </div>
            ),
          )}
          {waiting && <Waiting />}
          {failure && (
            <div className="space-y-2.5 rounded-2xl bg-(--chat-soft) p-3.5">
              <p>{failureText(failure)}</p>
              <button
                type="button"
                onClick={retry}
                className="min-h-11 rounded-xl bg-(--chat-accent) px-4 font-semibold text-(--chat-on-accent) transition-[scale] motion-safe:active:scale-[0.97]"
              >
                לנסות שוב
              </button>
            </div>
          )}
        </div>

        <form onSubmit={onSubmit} className="px-3.5 pt-2.5 pb-3">
          <div className="flex items-end gap-1 rounded-[1.125rem] border border-(--chat-edge) bg-(--chat-soft) p-1 focus-within:border-(--chat-accent) focus-within:ring-1 focus-within:ring-(--chat-accent)">
            <textarea
              ref={inputRef}
              aria-label="ההודעה שלך"
              placeholder="מה מחפשים?"
              rows={1}
              enterKeyHint="send"
              maxLength={CHAT_MESSAGE_MAX_LENGTH}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKey}
              // 16 pixels at least: an iPhone zooms the page in on a field with smaller text.
              className="field-sizing-content max-h-28 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-base leading-6 outline-none placeholder:text-(--chat-muted)"
            />
            <button
              type="submit"
              aria-label="שליחה"
              disabled={waiting || draft.trim() === ''}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-[0.875rem] bg-(--chat-accent) text-(--chat-on-accent) transition-[background-color,scale] disabled:cursor-not-allowed disabled:bg-(--chat-soft-hover) disabled:text-(--chat-muted) motion-safe:active:scale-95"
            >
              <SendIcon />
            </button>
          </div>
          {draft.length >= COUNT_FROM && (
            <p className="mt-1 px-1 text-xs text-(--chat-muted)">
              נשארו {CHAT_MESSAGE_MAX_LENGTH - draft.length} תווים
            </p>
          )}
          <p className="mt-2 text-center text-[0.6875rem] text-(--chat-muted)">
            {ASSISTANT_NAME} הוא AI ויכול לטעות.{' '}
            <Link
              to={paths.info('privacy')}
              onClick={onFollow}
              className="rounded underline underline-offset-2 hover:text-(--chat-text)"
            >
              {INFO_PAGES.privacy.label}
            </Link>
          </p>
        </form>
      </div>
    </dialog>
  )
}

function Answer({ children }: { children: ReactNode }) {
  return <p className="leading-relaxed break-words whitespace-pre-wrap">{children}</p>
}

function Reply({ text, onFollow }: { text: string; onFollow: () => void }) {
  const { parts, productIds } = useMemo(() => readReply(text), [text])
  return (
    <div className="space-y-2">
      {parts.length > 0 && (
        <Answer>
          <span className="sr-only">העוזר: </span>
          {parts.map((part, index) =>
            'to' in part ? (
              <Link
                key={index}
                to={part.to}
                onClick={onFollow}
                className="rounded font-medium text-(--chat-accent) underline underline-offset-4"
              >
                {part.text}
              </Link>
            ) : (
              part.text
            ),
          )}
        </Answer>
      )}
      {productIds.length > 0 && <ChatProducts ids={productIds} onFollow={onFollow} />}
    </div>
  )
}

/** Three dots while the answer is written, and a word about it when it takes long. */
function Waiting() {
  const [long, setLong] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="flex items-center gap-2.5 py-1 font-semibold text-(--chat-accent) motion-safe:animate-chat-in">
      <span className="flex gap-1" aria-hidden="true">
        <span className="size-2 rounded-full bg-current motion-safe:animate-chat-dot" />
        <span className="size-2 rounded-full bg-current [animation-delay:150ms] motion-safe:animate-chat-dot" />
        <span className="size-2 rounded-full bg-current [animation-delay:300ms] motion-safe:animate-chat-dot" />
      </span>
      {long ? 'זה לוקח קצת יותר זמן, עוד רגע…' : 'כותב תשובה…'}
    </div>
  )
}

function HeaderButton(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
      className="inline-flex size-11 items-center justify-center rounded-xl transition-[background-color,scale] hover:bg-(--chat-soft) motion-safe:active:scale-95"
    >
      {props.children}
    </button>
  )
}
