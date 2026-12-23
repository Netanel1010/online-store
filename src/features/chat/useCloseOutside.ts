import { useEffect, type RefObject } from 'react'

/** Moving further than this between press and release is a drag or a selection, not a click. */
const DRAG_DISTANCE = 10

const CONTROLS =
  'a, button, input, select, textarea, label, summary, dialog, [role="button"], [contenteditable]'

/**
 * Closes what floats over the page when the visitor clicks beside it. Where it leaves room for the
 * page, a click on a link, a button or a field is for the page and closes nothing; `anywhere` is for
 * a small screen, where any tap outside closes. Scrolling is not a click.
 */
export function useCloseOutside(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  anywhere: () => boolean,
  onClose: () => void,
) {
  useEffect(() => {
    if (!active) return
    let pressed: { x: number; y: number } | null = null
    // The path is that of the moment of the click, also for a button that it took away.
    const isOutside = (event: Event) => !event.composedPath().includes(ref.current!)

    const onDown = (event: PointerEvent) => {
      pressed = isOutside(event) ? { x: event.clientX, y: event.clientY } : null
    }
    const onClick = (event: MouseEvent) => {
      const from = pressed
      pressed = null
      // Without a press outside it is a key, or a drag that began inside.
      if (!from || !isOutside(event)) return
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_DISTANCE) return
      if (!anywhere() && event.target instanceof Element && event.target.closest(CONTROLS)) return
      onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [ref, active, anywhere, onClose])
}
