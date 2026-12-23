import { act, render, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { AssistantFigure } from './AssistantFigure'

type Options = { theme: string; onReady: () => void; onFail: () => void }

const { createMiniCase, figure } = vi.hoisted(() => ({
  createMiniCase: vi.fn(),
  figure: {
    setActive: vi.fn(),
    setMood: vi.fn(),
    setTheme: vi.fn(),
    attend: vi.fn(),
    dispose: vi.fn(),
  },
}))
vi.mock('./figure/miniCase', () => ({ createMiniCase }))

function browser({ webgl = true, reducedMotion = false } = {}) {
  if (webgl) vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }))
}

beforeEach(() => {
  vi.clearAllMocks()
  createMiniCase.mockReturnValue(figure)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const inputRef = createRef<HTMLElement>()
inputRef.current = document.createElement('textarea')
const base = { active: true, mood: 'idle', theme: 'dark', draft: '', inputRef } as const

const options = () => createMiniCase.mock.calls[0]![1] as Options
const picture = (container: HTMLElement) => container.querySelector('img')

describe('AssistantFigure', () => {
  it('shows the picture until the 3D figure is drawn, and tells the figure what happens', async () => {
    browser()
    const { container, rerender, unmount } = render(<AssistantFigure {...base} />)
    await waitFor(() => expect(figure.setActive).toHaveBeenCalledWith(true))
    expect(picture(container)).toBeInTheDocument()

    act(() => options().onReady())
    expect(picture(container)).not.toBeInTheDocument()

    rerender(<AssistantFigure {...base} mood="thinking" theme="light" draft="ש" active={false} />)
    expect(figure.setMood).toHaveBeenLastCalledWith('thinking')
    expect(figure.setTheme).toHaveBeenLastCalledWith('light')
    expect(figure.attend).toHaveBeenCalledWith(inputRef.current)
    expect(figure.setActive).toHaveBeenLastCalledWith(false)

    unmount()
    expect(figure.dispose).toHaveBeenCalledTimes(1)
  })

  it('goes back to the picture when the device cannot keep up', async () => {
    browser()
    const { container } = render(<AssistantFigure {...base} />)
    await waitFor(() => expect(createMiniCase).toHaveBeenCalled())
    act(() => options().onReady())

    act(() => options().onFail())

    expect(figure.dispose).toHaveBeenCalledTimes(1)
    expect(picture(container)).toBeInTheDocument()
  })

  it('stays a picture when the figure cannot be made', async () => {
    browser()
    createMiniCase.mockImplementation(() => {
      throw new Error('No fast WebGL 2 here')
    })
    const { container } = render(<AssistantFigure {...base} />)
    await waitFor(() => expect(createMiniCase).toHaveBeenCalled())
    await act(async () => {})
    expect(picture(container)).toBeInTheDocument()
  })

  it.each([
    ['without WebGL 2', { webgl: false }],
    ['when less motion is asked for', { reducedMotion: true }],
  ])('does not load the 3D figure %s', async (_, setting) => {
    browser(setting)
    render(<AssistantFigure {...base} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(createMiniCase).not.toHaveBeenCalled()
  })
})
