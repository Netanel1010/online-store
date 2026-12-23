import express from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.ts'
import { loadConfig } from '../config.ts'
import { createConcurrencyGate } from '../lib/concurrencyGate.ts'
import { createJsonLogger } from '../lib/logger.ts'
import { errorHandler } from '../middleware/errorHandler.ts'
import { listen } from '../testing/listen.ts'
import { readChatConfig } from './config.ts'
import { createChatRouter } from './routes.ts'
import { createChatService } from './service.ts'

const PASSWORD = 'a-test-password-for-the-chat'
const SESSION = '7b0d9e1c-3f5a-4c8e-9a51-2f6d0c4b8e10'
const GOOD = { message: 'כמה עולה RTX 5070?', sessionId: SESSION }

const open: { close: () => Promise<void> }[] = []
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => server.close()))
})

/** Stands in for n8n: a real HTTP server that records what it was sent. */
async function startAssistant(answer: express.RequestHandler) {
  const received: { body: unknown; authorization: string | undefined }[] = []
  const app = express()
  app.use(express.json())
  app.post(['/webhook/x/chat', '/webhook/feedback'], (req, res, next) => {
    received.push({ body: req.body, authorization: req.headers.authorization })
    return answer(req, res, next)
  })
  const server = await listen(app)
  open.push(server)
  return {
    url: `${server.url}/webhook/x/chat`,
    feedbackUrl: `${server.url}/webhook/feedback`,
    received,
  }
}

async function startApi(
  url: string,
  options: { timeoutMs?: number; max?: number; feedbackUrl?: string } = {},
) {
  const lines: string[] = []
  const write = (line: string) => void lines.push(line)
  const logger = createJsonLogger({ write, writeError: write })
  const app = express()
  app.use(express.json())
  app.use(
    '/api/chat',
    createChatRouter(
      createChatService({
        config: {
          url,
          password: PASSWORD,
          ...(options.feedbackUrl && { feedbackUrl: options.feedbackUrl }),
        },
        logger,
        ...(options.timeoutMs && { timeoutMs: options.timeoutMs }),
        gate: createConcurrencyGate({ maxConcurrent: 1, maxQueued: 0 }),
      }),
      { max: options.max ?? 100, windowMs: 60_000 },
      { max: options.max ?? 100, windowMs: 60_000 },
    ),
  )
  app.use(errorHandler(logger))
  const server = await listen(app)
  open.push(server)
  const send = (body: unknown, path = '/api/chat') =>
    fetch(`${server.url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  return { send, rate: (body: unknown) => send(body, '/api/chat/feedback'), lines }
}

const code = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code

describe('POST /api/chat', () => {
  it('passes the message on with the password and returns only the answer', async () => {
    const n8n = await startAssistant((_req, res) => res.json({ output: ' שלום! ', other: 1 }))
    const { send } = await startApi(n8n.url)

    const response = await send({ ...GOOD, message: '  היי  ' })

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ reply: 'שלום!', canRate: false })
    expect(n8n.received).toEqual([
      {
        body: { action: 'sendMessage', sessionId: SESSION, chatInput: 'היי' },
        authorization: `Basic ${Buffer.from(`store:${PASSWORD}`).toString('base64')}`,
      },
    ])
  })

  it.each([
    ['no message', { sessionId: SESSION }],
    ['an empty message', { ...GOOD, message: '   ' }],
    ['a message that is too long', { ...GOOD, message: 'א'.repeat(1001) }],
    ['a message that is not text', { ...GOOD, message: { $ne: '' } }],
    ['a session that is not a random id', { ...GOOD, sessionId: '1' }],
    ['another field, such as an action of n8n', { ...GOOD, action: 'loadPreviousSession' }],
  ])('refuses %s without asking the assistant', async (_name, body) => {
    const n8n = await startAssistant((_req, res) => res.json({ output: 'x' }))
    const { send } = await startApi(n8n.url)

    const response = await send(body)

    expect(response.status).toBe(400)
    expect(await code(response)).toBe('invalid_input')
    expect(n8n.received).toHaveLength(0)
  })

  it.each<[string, express.RequestHandler, string]>([
    ['refuses the password', (_req, res) => res.sendStatus(403), 'refused'],
    ['fails', (_req, res) => res.status(500).json({ message: 'inner detail' }), 'refused'],
    ['has nothing to say', (_req, res) => res.json({ output: '' }), 'unexpected answer'],
    ['answers with a page', (_req, res) => res.send('<html>'), 'unexpected answer'],
    ['answers with something else', (_req, res) => res.json([1]), 'unexpected answer'],
    ['sends us elsewhere', (_req, res) => res.redirect(307, '/other'), 'unreachable'],
    ['never answers', () => {}, 'timeout'],
    ['stops in the middle', (_req, res) => void res.write('{"output":'), 'timeout'],
  ])('answers chat_unavailable when the assistant %s', async (_name, answer, reason) => {
    const n8n = await startAssistant(answer)
    const { send, lines } = await startApi(n8n.url, { timeoutMs: 300 })

    const response = await send(GOOD)
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(JSON.parse(text).error.code).toBe('chat_unavailable')
    expect(text).not.toContain('inner detail')
    expect(lines.join('\n')).toContain(`"reason":"${reason}"`)
    // Neither the words of the visitor, nor the password, nor the address.
    for (const secret of [GOOD.message, SESSION, PASSWORD, n8n.url]) {
      expect(lines.join('\n') + text).not.toContain(secret)
    }
  })

  it('answers chat_unavailable when nothing listens at the address', async () => {
    const { send } = await startApi('http://127.0.0.1:1/chat')
    expect(await code(await send(GOOD))).toBe('chat_unavailable')
  })

  it('limits how many messages one visitor can send', async () => {
    const n8n = await startAssistant((_req, res) => res.json({ output: 'x' }))
    const { send } = await startApi(n8n.url, { max: 2 })
    await send(GOOD)
    await send(GOOD)

    const refused = await send(GOOD)

    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(n8n.received).toHaveLength(2)
  })

  it('turns away what it has no room for, and has room again afterwards', async () => {
    let finish = () => {}
    const n8n = await startAssistant((_req, res) => {
      finish = () => res.json({ output: 'x' })
    })
    const { send } = await startApi(n8n.url)
    const first = send(GOOD)
    await vi.waitFor(() => expect(n8n.received).toHaveLength(1))

    expect(await code(await send(GOOD))).toBe('server_busy')
    finish()
    expect((await first).status).toBe(200)

    const next = send(GOOD)
    await vi.waitFor(() => expect(n8n.received).toHaveLength(2))
    finish()
    expect((await next).status).toBe(200)
  })
})

describe('POST /api/chat/feedback', () => {
  const RATING = {
    id: SESSION,
    rating: 'down',
    reason: 'wrong',
    question: 'כמה עולה RTX 5070?',
    answer: '2,804 ש"ח',
  }
  const saved: express.RequestHandler = (_req, res) => res.json({ saved: true })

  it('is offered with an answer, and passes the rating on with the password', async () => {
    const n8n = await startAssistant((req, res) =>
      res.json(req.path.endsWith('chat') ? { output: 'x' } : { saved: true }),
    )
    const { send, rate } = await startApi(n8n.url, { feedbackUrl: n8n.feedbackUrl })

    expect(await (await send(GOOD)).json()).toEqual({ reply: 'x', canRate: true })
    const response = await rate(RATING)

    expect(response.status).toBe(204)
    expect(n8n.received[1]).toEqual({
      body: RATING,
      authorization: `Basic ${Buffer.from(`store:${PASSWORD}`).toString('base64')}`,
    })
  })

  it('keeps no email address or phone number, and leaves prices and models alone', async () => {
    const n8n = await startAssistant(saved)
    const { rate } = await startApi(n8n.url, { feedbackUrl: n8n.feedbackUrl })

    await rate({
      ...RATING,
      question: 'אני דנה, dana.l@example.co.il, 050-123 4567 או +972 (50) 1234567. יש RTX 5070?',
      answer: 'כן, ב-2,804 ש"ח. נחזור ל-dana.l@example.co.il',
    })

    expect(n8n.received[0]!.body).toMatchObject({
      question: 'אני דנה, [אימייל], [מספר] או [מספר]. יש RTX 5070?',
      answer: 'כן, ב-2,804 ש"ח. נחזור ל-[אימייל]',
    })
  })

  it.each([
    ['an id that is not random', { ...RATING, id: '1' }],
    ['another rating', { ...RATING, rating: 'maybe' }],
    ['another reason', { ...RATING, reason: 'חופשי' }],
    ['a reason for a good rating', { ...RATING, rating: 'up' }],
    ['no question', { ...RATING, question: ' ' }],
    ['an answer that is too long', { ...RATING, answer: 'א'.repeat(8001) }],
    ['another field', { ...RATING, email: 'a@example.com' }],
  ])('refuses %s', async (_name, body) => {
    const n8n = await startAssistant(saved)
    const { rate } = await startApi(n8n.url, { feedbackUrl: n8n.feedbackUrl })

    const response = await rate(body)

    expect(response.status).toBe(400)
    expect(n8n.received).toHaveLength(0)
  })

  it.each<[string, express.RequestHandler, string]>([
    ['is refused', (_req, res) => res.sendStatus(404), 'refused'],
    ['is not confirmed', (_req, res) => res.json({}), 'unexpected answer'],
    ['never ends', () => {}, 'timeout'],
  ])('says so when the saving %s, without the words in the log', async (_name, answer, reason) => {
    const n8n = await startAssistant(answer)
    const { rate, lines } = await startApi(n8n.url, {
      feedbackUrl: n8n.feedbackUrl,
      timeoutMs: 300,
    })

    const response = await rate(RATING)

    expect(response.status).toBe(503)
    expect(await code(response)).toBe('chat_unavailable')
    expect(lines.join('\n')).toContain(`"reason":"${reason}"`)
    expect(lines.join('\n')).not.toContain('5070')
  })

  it('is not there when there is nowhere to keep ratings', async () => {
    const n8n = await startAssistant(saved)
    const { rate } = await startApi(n8n.url)
    expect((await rate(RATING)).status).toBe(503)
    expect(n8n.received).toHaveLength(0)
  })

  it('has a limit of its own', async () => {
    const n8n = await startAssistant(saved)
    const { send, rate } = await startApi(n8n.url, { feedbackUrl: n8n.feedbackUrl, max: 1 })
    expect((await rate(RATING)).status).toBe(204)
    expect((await rate(RATING)).status).toBe(429)
    expect((await send(GOOD)).status).not.toBe(429)
  })
})

describe('the chat inside the API', () => {
  it('is off without settings, and everything else works', async () => {
    const server = await listen(createApp(loadConfig({})))
    open.push(server)

    const chat = await fetch(`${server.url}/api/chat`, { method: 'POST' })

    expect(chat.status).toBe(503)
    expect(await code(chat)).toBe('chat_unavailable')
    expect((await fetch(`${server.url}/api/health`)).status).toBe(200)
  })

  it('answers through the whole app when it is set up', async () => {
    const n8n = await startAssistant((_req, res) => res.json({ output: 'שלום' }))
    const config = loadConfig({ CHAT_URL: n8n.url, CHAT_PASSWORD: PASSWORD })
    const server = await listen(createApp(config))
    open.push(server)

    const response = await fetch(`${server.url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(GOOD),
    })

    expect(await response.json()).toEqual({ reply: 'שלום', canRate: false })
  })
})

describe('readChatConfig', () => {
  const URL_OK = 'https://n8n.example.com/webhook/x/chat'

  it('is off, without a problem, when nothing is set', () => {
    expect(readChatConfig({})).toEqual({ chat: null })
    expect(readChatConfig({ CHAT_URL: '', CHAT_PASSWORD: ' ' })).toEqual({ chat: null })
  })

  it('reads both settings', () => {
    expect(readChatConfig({ CHAT_URL: ` ${URL_OK} `, CHAT_PASSWORD: PASSWORD })).toEqual({
      chat: { url: URL_OK, password: PASSWORD },
    })
  })

  it.each([
    ['only an address', { CHAT_URL: URL_OK }],
    ['only a password', { CHAT_PASSWORD: PASSWORD }],
    ['an address that is not encrypted', { CHAT_URL: 'http://n8n.example.com/x' }],
    ['not an address', { CHAT_URL: 'n8n' }],
    ['a password inside the address', { CHAT_URL: 'https://me:hidden@n8n.example.com/x' }],
    ['a short password', { CHAT_URL: URL_OK, CHAT_PASSWORD: 'short-secret' }],
    ['a password that a header cannot carry', { CHAT_URL: URL_OK, CHAT_PASSWORD: 'א'.repeat(30) }],
  ])('switches the chat off, and does not stop the API, for %s', (name, env) => {
    const full = name.startsWith('only') ? env : { CHAT_PASSWORD: PASSWORD, ...env }
    const { chat, problem } = readChatConfig(full)

    expect(chat).toBeNull()
    expect(problem).toBeTruthy()
    for (const value of Object.values(full)) expect(problem).not.toContain(value)
    expect(() => loadConfig(full)).not.toThrow()
  })

  it('keeps the chat, without ratings, when only the feedback address is wrong', () => {
    const env = { CHAT_URL: URL_OK, CHAT_PASSWORD: PASSWORD }
    const good = 'https://n8n.example.com/webhook/feedback'
    expect(readChatConfig({ ...env, CHAT_FEEDBACK_URL: good })).toEqual({
      chat: { url: URL_OK, password: PASSWORD, feedbackUrl: good },
    })

    const warn = vi.fn()
    const config = loadConfig({ ...env, CHAT_FEEDBACK_URL: 'http://n8n.example.com/feedback' })
    createApp(config, { error: () => {}, warn })
    expect(config.chat).toEqual({ url: URL_OK, password: PASSWORD })
    expect(warn).toHaveBeenCalledWith('The feedback of the chat is off', {
      reason: 'CHAT_FEEDBACK_URL must be an https address without a user or password',
    })
  })

  it('says in the log that the chat is off, and why', () => {
    const warn = vi.fn()
    createApp(loadConfig({ CHAT_URL: URL_OK }), { error: () => {}, warn })
    expect(warn).toHaveBeenCalledWith('The chat is off', {
      reason: 'CHAT_URL and CHAT_PASSWORD must both be set',
    })
  })
})
