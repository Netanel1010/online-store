import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { useAuthStore } from '@/features/auth/authStore'
import { paths } from '@/app/paths'
import { makeProduct } from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { RouterProbe } from '@/test/RouterProbe'
import { ChatLauncher } from './ChatLauncher'

const launcher = () => screen.getByRole('button', { name: 'קייסי עוזר AI, פתיחת הצ׳אט' })
const input = () => screen.getByRole('textbox', { name: 'ההודעה שלך' })
const log = () => screen.getByRole('log')

const answer = (body: unknown, init?: ResponseInit) => Response.json(body, init)

const CARD = makeProduct({ id: 'A-1', name: 'כרטיס מסך', price: { current: 2804, original: 3000 } })

let catalogDown = false
afterEach(() => {
  catalogDown = false
})
function catalogAnswer(url: string): Response {
  if (catalogDown) return answer({}, { status: 500 })
  const asked = new URL(url).searchParams.get('ids')!.split(',')
  return answer({
    items: [CARD].filter((product) => asked.includes(product.id)),
    page: 1,
    limit: 100,
    total: 1,
    totalPages: 1,
  })
}

/** Answers the chat requests in order, and records what was sent. */
function stubChat(...answers: (() => Response | Promise<Response>)[]) {
  const sent: { message: string; sessionId: string }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    // The cards of the products in an answer ask the catalog.
    if (String(url).includes('/api/products?')) return catalogAnswer(String(url))
    sent.push(JSON.parse(String(init?.body)))
    return answers[sent.length - 1]!()
  })
  return sent
}

async function openChat() {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <ChatLauncher />
      <RouterProbe />
    </MemoryRouter>,
  )
  await user.click(launcher())
  await screen.findByRole('dialog', { name: 'קייסי' })
  return user
}

describe('the chat', () => {
  it('says at once that it is an AI that can be wrong, and is ready to type', async () => {
    await openChat()

    expect(screen.getByRole('dialog')).toHaveTextContent('עוזר ה-AI של N.M.S')
    expect(screen.getByRole('dialog')).toHaveTextContent('קייסי הוא AI ויכול לטעות')
    expect(screen.getByRole('link', { name: 'מדיניות פרטיות' })).toHaveAttribute('href', '/privacy')
    expect(input()).toHaveFocus()
  })

  it('sends with Enter, shows the product of the answer as a card, and keeps one conversation', async () => {
    const sent = stubChat(
      () => answer({ reply: 'הנה https://netanel1010.github.io/online-store/products/A-1' }),
      () => answer({ reply: '<b>שוב</b>' }),
    )
    const user = await openChat()

    await user.type(input(), '  כמה עולה?{Shift>}{Enter}{/Shift}תודה{Enter}')

    // The name and the price are those of the catalog.
    const card = await screen.findByRole('link', { name: /כרטיס מסך.*2,804/ })
    expect(card).toHaveAttribute('href', '/products/A-1')
    expect(input()).toHaveValue('')
    await user.type(input(), 'ועוד{Enter}')
    // What the model writes is text, never HTML.
    expect(await screen.findByText(/<b>שוב<\/b>/)).toBeInTheDocument()

    expect(sent.map((request) => request.message)).toEqual(['כמה עולה?\nתודה', 'ועוד'])
    expect(sent[0]!.sessionId).toMatch(/^[0-9a-f-]{36}$/)
    expect(sent[1]!.sessionId).toBe(sent[0]!.sessionId)
  })

  it('does not send an empty message, or a second one while it waits', async () => {
    let finish: (response: Response) => void = () => {}
    const sent = stubChat(() => new Promise<Response>((resolve) => (finish = resolve)))
    const user = await openChat()
    await user.type(input(), '   {Enter}')
    expect(sent).toHaveLength(0)

    await user.type(input(), 'א{Enter}')
    expect(await screen.findByText('כותב תשובה…')).toBeInTheDocument()
    await user.type(input(), 'ב{Enter}')

    expect(sent).toHaveLength(1)
    expect(input()).toHaveValue('ב')
    await act(async () => finish(answer({ reply: 'תשובה' })))
    expect(log()).toHaveTextContent('תשובה')
  })

  it('does not send while an input method is still composing a word', async () => {
    const sent = stubChat(() => answer({ reply: 'x' }))
    const user = await openChat()
    await user.type(input(), 'א')
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    expect(sent).toHaveLength(0)
  })

  it('says that the store still works when the assistant is away, and can try again', async () => {
    const sent = stubChat(
      () => answer({ error: { code: 'chat_unavailable', message: 'x' } }, { status: 503 }),
      () => Promise.reject(new TypeError('offline')),
      () => answer({ something: 'else' }),
      () => answer({ reply: 'חזרתי' }),
    )
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')

    for (let count = 1; count <= 3; count += 1) {
      await screen.findByText('הצ׳אט לא זמין כרגע. החנות עצמה ממשיכה לעבוד כרגיל.')
      expect(sent).toHaveLength(count)
      await user.click(screen.getByRole('button', { name: 'לנסות שוב' }))
    }

    await waitFor(() => expect(log()).toHaveTextContent('חזרתי'))
    expect(screen.queryByRole('button', { name: 'לנסות שוב' })).not.toBeInTheDocument()
    expect(screen.getAllByText('שאלה')).toHaveLength(1)
  })

  it('has no thumbs when ratings are not kept', async () => {
    stubChat(() => answer({ reply: 'תשובה' }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await waitFor(() => expect(log()).toHaveTextContent('תשובה'))
    expect(screen.queryByRole('button', { name: 'התשובה עזרה' })).not.toBeInTheDocument()
  })

  it('sends a thumb with the question and the answer, then the reason, as one rating', async () => {
    const kept = () => new Response(null, { status: 204 })
    const sent = stubChat(() => answer({ reply: 'תשובה', canRate: true }), kept, kept, kept)
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')

    await user.click(await screen.findByRole('button', { name: 'התשובה לא עזרה' }))
    await user.click(screen.getByRole('button', { name: 'לא נכון' }))

    expect(screen.getByText('תודה!')).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'לא נכון' })).not.toBeInTheDocument()
    const rating = { rating: 'down', question: 'שאלה', answer: 'תשובה' }
    expect(sent[1]).toEqual({ ...rating, id: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(sent[2]).toEqual({ ...sent[1], reason: 'wrong' })

    // A change of mind replaces it, and pressing the same thumb again sends nothing.
    const up = screen.getByRole('button', { name: 'התשובה עזרה' })
    await user.click(up)
    await user.click(up)
    expect(up).toHaveAttribute('aria-pressed', 'true')
    expect(sent).toHaveLength(4)
    expect(sent[3]).toEqual({ ...sent[1], rating: 'up' })
  })

  it('sends the reason only after the thumb was answered, so the last one is what stays', async () => {
    let finish: (response: Response) => void = () => {}
    const kept = () => new Response(null, { status: 204 })
    const sent = stubChat(
      () => answer({ reply: 'תשובה', canRate: true }),
      () => new Promise<Response>((resolve) => (finish = resolve)),
      kept,
    )
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await user.click(await screen.findByRole('button', { name: 'התשובה לא עזרה' }))
    await user.click(screen.getByRole('button', { name: 'לא נכון' }))
    expect(sent).toHaveLength(2)

    await act(async () => finish(kept()))

    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[2]).toMatchObject({ reason: 'wrong' })
  })

  it('says when a rating was not kept, and lets the visitor press again', async () => {
    stubChat(
      () => answer({ reply: 'תשובה', canRate: true }),
      () => answer({}, { status: 503 }),
      () => new Response(null, { status: 204 }),
    )
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    const up = await screen.findByRole('button', { name: 'התשובה עזרה' })

    await user.click(up)
    expect(await screen.findByText('הדירוג לא נשמר. אפשר לנסות שוב.')).toBeInTheDocument()
    expect(up).toHaveAttribute('aria-pressed', 'false')

    await user.click(up)
    expect(await screen.findByText('תודה!')).toBeInTheDocument()
  })

  it('links to a product that the catalog could not show', async () => {
    catalogDown = true
    stubChat(() => answer({ reply: 'https://netanel1010.github.io/online-store/products/A-1' }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')

    expect(await screen.findByRole('link', { name: 'לעמוד המוצר A-1' })).toHaveAttribute(
      'href',
      '/products/A-1',
    )
  })

  it('marks an answer that came after the window was closed, until it is opened', async () => {
    let finish: (response: Response) => void = () => {}
    stubChat(() => new Promise<Response>((resolve) => (finish = resolve)))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await user.keyboard('{Escape}')
    expect(launcher()).toBeInTheDocument()

    await act(async () => finish(answer({ reply: 'תשובה' })))

    const marked = screen.getByRole('button', { name: /יש תשובה חדשה/ })
    expect(screen.getByText('התקבלה תשובה בצ׳אט')).toBeInTheDocument()
    await user.click(marked)
    expect(log()).toHaveTextContent('תשובה')
    await user.keyboard('{Escape}')
    expect(launcher()).toBeInTheDocument()
  })

  it('says above every message who wrote it', async () => {
    stubChat(() => answer({ reply: 'תשובה' }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await waitFor(() => expect(log()).toHaveTextContent('תשובה'))

    const said = [...log().querySelectorAll('[data-message]')].map((node) => node.textContent)
    expect(said[0]).toBe('את/השאלה')
    expect(said[1]).toMatch(/^קייסיתשובה/)
  })

  it('copies an answer with its addresses, also when answers cannot be rated', async () => {
    const address = 'https://netanel1010.github.io/online-store/products/A-1'
    stubChat(() => answer({ reply: `**כרטיס** טוב\n[לעמוד](${address})` }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')

    await user.click(await screen.findByRole('button', { name: 'העתקת התשובה' }))

    expect(await screen.findByText('הועתק')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(`כרטיס טוב\nלעמוד: ${address}`)
  })

  it('says when the browser did not let it copy', async () => {
    stubChat(() => answer({ reply: 'תשובה' }))
    const user = await openChat()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'))
    await user.type(input(), 'שאלה{Enter}')

    await user.click(await screen.findByRole('button', { name: 'העתקת התשובה' }))

    expect(await screen.findByText('ההעתקה לא הצליחה')).toBeInTheDocument()
  })

  describe('writing an answer', () => {
    const words = 'המעבד ולוח האם חייבים להתאים'
    const link = '[לעמוד המוצר](https://netanel1010.github.io/online-store/products/A-1) בחנות'
    let frames: FrameRequestCallback[] = []
    /** Runs what waits for the next frame, this long after the answer came. */
    const after = (ms: number) =>
      act(async () => frames.splice(0).forEach((frame) => frame(ms + 1)))

    function allowMotion(allowed: boolean) {
      frames = []
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes(allowed ? 'no-preference' : 'reduce)'),
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
      vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
      vi.stubGlobal('cancelAnimationFrame', () => {})
    }
    afterEach(() => vi.unstubAllGlobals())

    it('shows the words one after the other, and what belongs under them at the end', async () => {
      allowMotion(true)
      stubChat(() => answer({ reply: `${words} ${link}`, canRate: true }))
      const user = await openChat()
      await user.type(input(), 'שאלה{Enter}')
      await waitFor(() => expect(screen.queryByText('כותב תשובה…')).not.toBeInTheDocument())

      await after(0)
      await after(60)
      // Whole words only, and nothing of it is read out before it is complete.
      const begun = screen.getByText(/^המעבד/)
      expect(words.startsWith(begun.textContent)).toBe(true)
      expect(begun.textContent).toMatch(/[א-ת]$/)
      expect(begun.textContent).not.toBe(words)
      expect(begun.closest('[aria-hidden="true"]')).not.toBeNull()
      expect(screen.queryByRole('button', { name: 'התשובה עזרה' })).not.toBeInTheDocument()

      await after(5000)
      const whole = screen.getByRole('link', { name: 'לעמוד המוצר' }).closest('p')!
      expect(whole).toHaveTextContent(`${words} לעמוד המוצר בחנות`)
      expect(whole.closest('[aria-hidden="true"]')).toBeNull()
      expect(screen.getByRole('button', { name: 'התשובה עזרה' })).toBeInTheDocument()
    })

    it('shows it whole to somebody who asked for less motion', async () => {
      allowMotion(false)
      stubChat(() => answer({ reply: words, canRate: true }))
      const user = await openChat()
      await user.type(input(), 'שאלה{Enter}')

      expect(await screen.findByRole('button', { name: 'התשובה עזרה' })).toBeInTheDocument()
      expect(log()).toHaveTextContent(words)
    })

    it('has it ready when it came while the window was closed', async () => {
      allowMotion(true)
      let finish: (response: Response) => void = () => {}
      stubChat(() => new Promise<Response>((resolve) => (finish = resolve)))
      const user = await openChat()
      await user.type(input(), 'שאלה{Enter}')
      await user.keyboard('{Escape}')
      await act(async () => finish(answer({ reply: words })))

      await user.click(screen.getByRole('button', { name: /יש תשובה חדשה/ }))
      expect(log()).toHaveTextContent(words)
    })
  })

  it('says how long to wait after too many messages', async () => {
    stubChat(() => answer({}, { status: 429, headers: { 'Retry-After': '1500' } }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')

    expect(await screen.findByText(/אפשר להמשיך בעוד 25 דקות/)).toBeInTheDocument()
  })

  it('closes with Escape, gives the focus back and keeps the conversation', async () => {
    stubChat(() => answer({ reply: 'תשובה' }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await waitFor(() => expect(log()).toHaveTextContent('תשובה'))

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(launcher()).toHaveFocus()
    await user.click(launcher())
    expect(log()).toHaveTextContent('תשובה')
  })

  describe('a click beside the window', () => {
    async function openBesidePage() {
      const user = userEvent.setup()
      render(
        <MemoryRouter>
          <p>טקסט בדף</p>
          <input aria-label="חיפוש" />
          <button type="button">לסל</button>
          <ChatLauncher />
        </MemoryRouter>,
      )
      await user.click(launcher())
      await screen.findByRole('dialog', { name: 'קייסי' })
      return user
    }
    const page = () => screen.getByText('טקסט בדף')
    afterEach(() => vi.unstubAllGlobals())

    it('closes it on an empty place, and keeps the conversation and the draft', async () => {
      stubChat(() => answer({ reply: 'תשובה' }))
      const user = await openBesidePage()
      await user.type(input(), 'שאלה{Enter}')
      await waitFor(() => expect(log()).toHaveTextContent('תשובה'))
      await user.type(input(), 'עוד')

      await user.click(page())

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(launcher()).toHaveFocus()
      await user.click(launcher())
      expect(log()).toHaveTextContent('תשובה')
      expect(input()).toHaveValue('עוד')
    })

    it('leaves it open for a button or a field of the page, and for a click inside', async () => {
      const user = await openBesidePage()
      await user.click(screen.getByRole('button', { name: 'לסל' }))
      await user.click(screen.getByRole('textbox', { name: 'חיפוש' }))
      await user.click(screen.getByText('היי! מה בונים היום?'))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('leaves it open for a drag, and for a selection that began inside', async () => {
      const user = await openBesidePage()
      await user.pointer([
        { keys: '[MouseLeft>]', target: page(), coords: { x: 0, y: 0 } },
        { keys: '[/MouseLeft]', target: page(), coords: { x: 60, y: 0 } },
      ])
      await user.pointer([
        { keys: '[MouseLeft>]', target: screen.getByText('היי! מה בונים היום?') },
        { keys: '[/MouseLeft]', target: page() },
      ])
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('closes it on anything on a small screen, and leaves the focus where it was pressed', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes('max-width'),
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
      const user = await openBesidePage()
      const search = screen.getByRole('textbox', { name: 'חיפוש' })

      await user.click(search)

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(search).toHaveFocus()
    })
  })

  it('turns light and dark again with the button, and remembers it for the next visit', async () => {
    const user = await openChat()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('data-theme', 'dark')

    await user.click(screen.getByRole('button', { name: 'מעבר לחלון בהיר' }))
    expect(dialog).toHaveAttribute('data-theme', 'light')
    expect(dialog.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('assistant-light.webp'),
    )

    cleanup()
    const again = await openChat()
    expect(screen.getByRole('dialog')).toHaveAttribute('data-theme', 'light')
    await again.click(screen.getByRole('button', { name: 'מעבר לחלון כהה' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('data-theme', 'dark')
  })

  it('opens dark, and still changes, in a browser that blocks storage', async () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    const user = await openChat()

    await user.click(screen.getByRole('button', { name: 'מעבר לחלון בהיר' }))

    expect(screen.getByRole('dialog')).toHaveAttribute('data-theme', 'light')
  })

  it('starts over with a new id, and drops an answer that was on its way', async () => {
    let finish: (response: Response) => void = () => {}
    const sent = stubChat(
      () => new Promise<Response>((resolve) => (finish = resolve)),
      () => answer({ reply: 'חדש' }),
    )
    const user = await openChat()
    await user.type(input(), 'ישן{Enter}')
    await user.click(await screen.findByRole('button', { name: 'שיחה חדשה' }))
    await act(async () => finish(answer({ reply: 'מאוחר' })))
    expect(log()).not.toHaveTextContent(/ישן|מאוחר/)

    await user.type(input(), 'שוב{Enter}')

    await waitFor(() => expect(log()).toHaveTextContent('חדש'))
    expect(sent[1]!.sessionId).not.toBe(sent[0]!.sessionId)
  })

  it('is emptied when the account signs out, and not when a guest signs in', async () => {
    stubChat(() => answer({ reply: 'תשובה' }))
    const user = await openChat()
    await user.type(input(), 'שאלה{Enter}')
    await waitFor(() => expect(log()).toHaveTextContent('תשובה'))

    act(() =>
      useAuthStore.setState({ user: { id: 'u1', name: 'א', email: 'a@example.com' } as never }),
    )
    expect(log()).toHaveTextContent('תשובה')
    act(() => useAuthStore.setState({ user: null }))
    expect(log()).not.toHaveTextContent('תשובה')
  })
})

describe('the setting of the build', () => {
  it('leaves the chat, and what is said about it, out of a site that was not built with it', async () => {
    renderApp(paths.info('privacy'))
    await screen.findByRole('heading', { level: 1, name: 'מדיניות פרטיות' })

    expect(screen.queryByRole('button', { name: /צ׳אט/ })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).not.toHaveTextContent('Groq')
    expect(screen.getByRole('main')).toHaveTextContent('מלבד האחסון המתואר למעלה.')
  })

  it('puts both on a site that was', async () => {
    vi.stubEnv('VITE_CHAT', 'on')
    try {
      renderApp(paths.info('privacy'))
      await screen.findByRole('heading', { level: 1, name: 'מדיניות פרטיות' })

      expect(launcher()).toBeInTheDocument()
      expect(screen.getByRole('main')).toHaveTextContent('Groq')
      expect(screen.getByRole('main')).toHaveTextContent('מלבד האחסון והצ׳אט המתוארים למעלה.')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
