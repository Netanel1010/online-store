import { SITE_URL } from '@/lib/seo'

/** A piece of an answer: text, or a link to a page of this store (a path for the router). */
export type ReplyPart = { text: string } | { text: string; to: string }

export interface Reply {
  parts: ReplyPart[]
  /** The products the answer links to, each once: they are shown as cards under it. */
  productIds: string[]
}

// [a label](address), or an address on its own.
const LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>()[\]"']+/g

/** The page of the store that an address leads to, or null when it leads anywhere else. */
function storePath(address: string): string | null {
  if (!URL.canParse(address)) return null
  const { href } = new URL(address)
  if (!href.startsWith(SITE_URL)) return null
  // One slash exactly: an address that starts with two is another site to a browser.
  return `/${href.slice(SITE_URL.length).replace(/^\/+/, '')}`
}

const withoutBold = (reply: string) => reply.replace(/\*\*([^*\n]+)\*\*/g, '$1')

/** An answer as plain text to paste elsewhere: every address stays, after its label. */
export const replyToCopy = (reply: string) =>
  withoutBold(reply).replace(LINK, (whole, label?: string, address?: string) =>
    label ? `${label}: ${address}` : whole,
  )

/** The product a path shows. Only what the API accepts as an id, so one odd id cannot fail the rest. */
const productOf = (path: string) =>
  /^\/products\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/?$/.exec(path)?.[1]

/** What is left at the end of a line whose product addresses became cards: " – פרטים: , ". */
const LEFTOVER = /[\s,–—-]*(?:(?:לפרטים|פרטים|קישור|לינק)(?: נוספים)?)?[\s:,–—-]*\.?\s*$/

/**
 * Reads an answer into text, links and products. What the language model wrote is never treated as
 * HTML, and only an address of this store becomes a link: any other stays plain text, so an answer
 * cannot lead a visitor to a site that somebody talked the model into naming.
 *
 * A bare address of a product at the end of a line is left out of the text: its card says more.
 */
export function readReply(reply: string): Reply {
  const productIds = new Set<string>()
  const lines = withoutBold(reply)
    .split('\n')
    .map((line) => readLine(line, productIds))
    // A line that held nothing but addresses is gone, and a gap is never more than one line.
    .filter((line): line is ReplyPart[] => line !== null)

  const parts: ReplyPart[] = []
  const add = (part: ReplyPart) => {
    const last = parts.at(-1)
    if (last && !('to' in last) && !('to' in part)) last.text += part.text
    else parts.push({ ...part })
  }
  lines.forEach((line, index) => {
    if (index > 0) add({ text: '\n' })
    line.forEach(add)
  })
  const tail = parts.at(-1)
  if (tail && !('to' in tail)) tail.text = tail.text.trimEnd()
  return { parts: parts.filter((part) => part.text !== ''), productIds: [...productIds] }
}

/** The parts of one line, or null when nothing is left of it. */
function readLine(line: string, productIds: Set<string>): ReplyPart[] | null {
  const parts: (ReplyPart & { bareProduct?: boolean })[] = []
  let from = 0
  for (const match of line.matchAll(LINK)) {
    const label = match[1]
    // A dot or a comma after an address belongs to the sentence.
    const whole = label ? match[0] : match[0].replace(/[.,:;!?]+$/, '')
    const path = storePath(match[2] ?? whole)
    if (path === null) continue
    const product = productOf(path)
    if (product) productIds.add(product)
    if (match.index > from) parts.push({ text: line.slice(from, match.index) })
    parts.push({
      text: label ?? (product ? 'לעמוד המוצר' : 'לעמוד באתר'),
      to: path,
      bareProduct: !label && product !== undefined,
    })
    from = match.index + whole.length
  }
  if (from < line.length) parts.push({ text: line.slice(from) })

  // From the end of the line back: addresses of products, and what only stood between them.
  let end = parts.length
  let dropped = false
  while (end > 0) {
    const part = parts[end - 1]!
    if (part.bareProduct) dropped = true
    else if ('to' in part || !/^[\s,.–—-]*(?:ו-?)?\s*$/.test(part.text)) break
    end -= 1
  }
  if (!dropped) return parts.map(plain)

  const kept = parts.slice(0, end).map(plain)
  const last = kept.at(-1)
  if (last && !('to' in last)) last.text = last.text.replace(LEFTOVER, '')
  // A bullet or a number with nothing after it says nothing.
  const text = kept.map((part) => part.text).join('')
  return /^\s*(?:[-*•]|\d+[.)])?\s*$/.test(text) ? null : kept
}

const plain = (part: ReplyPart): ReplyPart =>
  'to' in part ? { text: part.text, to: part.to } : { text: part.text }
