import { useEffect, useRef, useState, type RefObject } from 'react'
import { AssistantPicture } from './AssistantPicture'
import type { MiniCase } from './figure/miniCase'
import type { Mood } from './figure/mind'
import type { ChatTheme } from './useChatTheme'

/** Whether the moving figure is wanted here at all; whether the device can draw it shows later. */
function mayMove(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  return (
    'WebGL2RenderingContext' in window &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !connection?.saveData
  )
}

interface AssistantFigureProps {
  active: boolean
  mood: Mood
  theme: ChatTheme
  /** What the visitor has written so far, and where: the figure looks at it. */
  draft: string
  inputRef: RefObject<HTMLElement | null>
}

/**
 * The assistant, sitting on the edge of the window. It is a picture first. The 3D figure, with the
 * library that draws it, is loaded only now that the chat is open, and takes the picture's place where
 * the device draws it well. It says nothing that the conversation does not say in words.
 */
export function AssistantFigure({ active, mood, theme, draft, inputRef }: AssistantFigureProps) {
  const holderRef = useRef<HTMLDivElement>(null)
  const [figure, setFigure] = useState<MiniCase | null>(null)
  const [drawn, setDrawn] = useState(false)
  const firstTheme = useRef(theme)

  useEffect(() => {
    if (!mayMove()) return
    let current: MiniCase | null = null
    let ended = false
    const end = () => {
      ended = true
      current?.dispose()
      current = null
      setFigure(null)
      setDrawn(false)
    }
    import('./figure/miniCase')
      .then(({ createMiniCase }) => {
        if (ended || !holderRef.current) return
        current = createMiniCase(holderRef.current, {
          theme: firstTheme.current,
          onReady: () => setDrawn(true),
          onFail: end,
        })
        setFigure(current)
      })
      // Not loaded, or not possible here: the picture is enough.
      .catch(() => {})
    return end
  }, [])

  useEffect(() => figure?.setActive(active), [figure, active])
  useEffect(() => figure?.setMood(mood), [figure, mood])
  useEffect(() => figure?.setTheme(theme), [figure, theme])
  useEffect(() => {
    if (draft !== '' && inputRef.current) figure?.attend(inputRef.current)
  }, [figure, draft, inputRef])

  return (
    <div aria-hidden="true" className="chat-figure">
      {!drawn && <AssistantPicture theme={theme} className="absolute inset-0" />}
      <div ref={holderRef} className={`absolute inset-0 ${drawn ? '' : 'opacity-0'}`} />
    </div>
  )
}
