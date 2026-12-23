import { fireEvent, render } from '@testing-library/react'
import { stubReducedMotion } from '@/test/reducedMotion'
import { AssistantPicture } from './AssistantPicture'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(900, 600, 100, 100),
  )
  const { container, unmount } = render(<AssistantPicture theme="dark" className="relative" />)
  const eyes = container.querySelector<SVGGElement>('g.transition-transform')!
  return { gaze: () => eyes.style.transform, unmount }
}

const moveTo = (clientX: number, clientY: number, pointerType = 'mouse') => {
  const event = new MouseEvent('pointermove', { clientX, clientY, bubbles: true })
  fireEvent(window, Object.assign(event, { pointerType }))
  vi.advanceTimersByTime(20)
}

describe('AssistantPicture', () => {
  it('looks at the pointer, and back at the page when the pointer leaves', () => {
    const { gaze } = setup()
    const rest = gaze()

    moveTo(0, 0)
    expect(gaze()).toBe('translate(-13px, -15px)')
    moveTo(2000, 2000)
    expect(gaze()).toBe('translate(13px, 15px)')

    fireEvent(document.documentElement, new MouseEvent('pointerleave'))
    expect(gaze()).toBe(rest)
  })

  it('does not follow a finger that scrolls', () => {
    const { gaze } = setup()
    const rest = gaze()
    moveTo(2000, 2000, 'touch')
    expect(gaze()).toBe(rest)
  })

  it('stays still, without a timer, when less motion is asked for', () => {
    stubReducedMotion(true)
    const { gaze } = setup()
    const rest = gaze()
    moveTo(2000, 2000)
    expect(gaze()).toBe(rest)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves nothing running behind', () => {
    const { unmount } = setup()
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
