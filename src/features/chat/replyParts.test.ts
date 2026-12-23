import { readReply } from './replyParts'

const SITE = 'https://netanel1010.github.io/online-store'
const A = `${SITE}/products/N4070GAMINGOCV212GD`
const B = `${SITE}/products/N5070WF3OC12GD`

describe('readReply', () => {
  it('leaves plain text alone and drops the stars of bold text', () => {
    expect(readReply('שלום **לך**\n\n- מה שלומך?')).toEqual({
      parts: [{ text: 'שלום לך\n\n- מה שלומך?' }],
      productIds: [],
    })
  })

  it('takes the product addresses out of the lines of a comparison, as the assistant writes them', () => {
    const reply = `ההבדלים:\n1. זיכרון – 12GB – פרטים: ${A}, ${B}\n2. סוג – GDDR7 (${B})\nקישור: ${A}.\n- ${B}`
    expect(readReply(reply)).toEqual({
      parts: [
        { text: 'ההבדלים:\n1. זיכרון – 12GB\n2. סוג – GDDR7 (' },
        { text: 'לעמוד המוצר', to: '/products/N5070WF3OC12GD' },
        { text: ')' },
      ],
      productIds: ['N4070GAMINGOCV212GD', 'N5070WF3OC12GD'],
    })
  })

  it('keeps a price that stands before the address', () => {
    expect(readReply(`RTX 5070 | 2,804 ₪ - ${B}`).parts).toEqual([{ text: 'RTX 5070 | 2,804 ₪' }])
  })

  it('has no text when the answer was only an address', () => {
    expect(readReply(B)).toEqual({ parts: [], productIds: ['N5070WF3OC12GD'] })
  })

  it('keeps a link that is inside a sentence, or has a label of its own', () => {
    expect(readReply(`ראו ${B} לפני הקנייה, או [את זה](${A}) מחר`)).toEqual({
      parts: [
        { text: 'ראו ' },
        { text: 'לעמוד המוצר', to: '/products/N5070WF3OC12GD' },
        { text: ' לפני הקנייה, או ' },
        { text: 'את זה', to: '/products/N4070GAMINGOCV212GD' },
        { text: ' מחר' },
      ],
      productIds: ['N5070WF3OC12GD', 'N4070GAMINGOCV212GD'],
    })
  })

  it.each([
    'https://evil.example/online-store/products/A',
    'https://netanel1010.github.io.evil.example/online-store/',
    'https://netanel1010.github.io/another-project/',
    `${SITE}/../another-project/`,
    '[לחצו כאן](https://evil.example)',
    '[x](javascript:alert(1))',
    '<img src=x onerror=alert(1)>',
  ])('makes no link of %s', (text) => {
    expect(readReply(text)).toEqual({ parts: [{ text }], productIds: [] })
  })

  it('never makes a path that a browser would read as another site', () => {
    expect(readReply(`${SITE}//evil.example/x`)).toEqual({
      parts: [{ text: 'לעמוד באתר', to: '/evil.example/x' }],
      productIds: [],
    })
  })

  it('does not ask the catalog about an id that it would refuse', () => {
    expect(readReply(`${SITE}/products/a%20b`).productIds).toEqual([])
  })
})
