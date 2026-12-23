import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ErrorBoundary } from '@/components/shared/ErrorBoundary'
import { ASSISTANT_NAME } from './assistantName'
import { AssistantPicture } from './AssistantPicture'
import { useChatTheme } from './useChatTheme'

// Most visits never open the chat, so only this button is part of the first page.
const ChatPanel = lazy(() => import('./ChatPanel').then((m) => ({ default: m.ChatPanel })))

/** The assistant in the corner, and the chat window once it has been asked for. */
export function ChatLauncher() {
  const [open, setOpen] = useState(false)
  // Once loaded, the window stays: closing it keeps the conversation.
  const [wanted, setWanted] = useState(false)
  // An answer can take a while: one that comes after the window was closed is marked on the button.
  const [answers, setAnswers] = useState(0)
  const [seen, setSeen] = useState(0)
  const { theme, toggleTheme } = useChatTheme()
  const unread = !open && answers > seen
  const buttonRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  // The button is hidden while the window is open, so it can take the focus back only after that.
  // It leaves the focus with what the visitor pressed to close the window, a search box for example.
  useEffect(() => {
    const focused = document.activeElement
    const free = !focused || focused === document.body || focused.closest('dialog:not([open])')
    if (wasOpen.current && !open && free) buttonRef.current?.focus()
    wasOpen.current = open
  }, [open])

  const close = useCallback(() => {
    setSeen(answers)
    setOpen(false)
  }, [answers])

  return (
    // Whatever goes wrong in the chat stays in its corner: the store does not show it.
    <ErrorBoundary
      fallback={() => (
        <p
          role="alert"
          className="fixed start-4 bottom-4 z-40 max-w-64 rounded-lg bg-ink px-4 py-3 text-sm text-white shadow-lg"
        >
          הצ׳אט לא נטען. אפשר לרענן את הדף ולנסות שוב.
        </p>
      )}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${ASSISTANT_NAME} עוזר AI, פתיחת הצ׳אט${unread ? ', יש תשובה חדשה' : ''}`}
        aria-haspopup="dialog"
        hidden={open}
        onClick={() => {
          setWanted(true)
          setOpen(true)
        }}
        className="fixed start-2 bottom-2 z-40 flex w-23 flex-col items-center rounded-2xl drop-shadow-[0_8px_10px_rgb(15_23_42/0.27)] transition-[scale] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] sm:start-3.5 sm:bottom-3.5 sm:w-26 motion-safe:hover:scale-105 motion-safe:active:scale-95 [&[hidden]]:hidden print:hidden"
      >
        <AssistantPicture theme={theme} className="relative size-19 sm:size-23" />
        <span className="-mt-1.5 rounded-full border border-line bg-white px-2 py-0.5 text-xs leading-4 whitespace-nowrap text-ink">
          <b>{ASSISTANT_NAME}</b> עוזר AI
        </span>
        {unread && (
          <span className="absolute end-1 top-1 size-4 rounded-full border-2 border-white bg-sale" />
        )}
      </button>
      <p role="status" className="sr-only">
        {unread && 'התקבלה תשובה בצ׳אט'}
      </p>
      {wanted && (
        <Suspense fallback={null}>
          <ChatPanel
            open={open}
            theme={theme}
            onToggleTheme={toggleTheme}
            onClose={close}
            onAnswers={setAnswers}
          />
        </Suspense>
      )}
    </ErrorBoundary>
  )
}
