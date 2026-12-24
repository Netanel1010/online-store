import { useEffect, useState } from 'react'
import { CopyIcon } from '@/components/icons'
import { replyToCopy } from './replyParts'

const RESULT_MS = 2_500

/** Copies an answer, and says for a moment whether it worked. */
export function CopyAnswer({ answer }: { answer: string }) {
  const [result, setResult] = useState<{ copied: boolean } | null>(null)

  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(null), RESULT_MS)
    return () => clearTimeout(timer)
  }, [result])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(replyToCopy(answer))
      setResult({ copied: true })
    } catch {
      // The browser may refuse, and has no clipboard at all on an address without https.
      setResult({ copied: false })
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="העתקת התשובה"
        title="העתקת התשובה"
        onClick={() => void copy()}
        className="inline-flex size-11 items-center justify-center rounded-xl text-(--chat-muted) transition-[background-color,color,scale] hover:bg-(--chat-soft) hover:text-(--chat-text) motion-safe:active:scale-95"
      >
        <CopyIcon className="size-4.5" />
      </button>
      <span role="status" className="self-center text-[0.8125rem] text-(--chat-muted)">
        {result && (result.copied ? 'הועתק' : 'ההעתקה לא הצליחה')}
      </span>
    </>
  )
}
