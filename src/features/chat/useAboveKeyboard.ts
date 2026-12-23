import { useEffect, type RefObject } from 'react'

/** Less than this is the browser's own bars coming and going, not a keyboard. */
const SMALLEST_KEYBOARD = 120

/**
 * Keeps an element that is fixed to the bottom of the screen above the keyboard of a phone. The
 * keyboard does not change the page's own size, so a browser would leave the element behind it: the
 * height it covers is given to the style sheet as `--keyboard`.
 */
export function useAboveKeyboard(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const viewport = window.visualViewport
    const element = ref.current
    if (!active || !viewport || !element) return
    const update = () => {
      // Zooming in makes the visible part smaller as well, and moves nothing.
      const covered =
        viewport.scale > 1 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop
      element.style.setProperty('--keyboard', `${covered > SMALLEST_KEYBOARD ? covered : 0}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      element.style.removeProperty('--keyboard')
    }
  }, [ref, active])
}
