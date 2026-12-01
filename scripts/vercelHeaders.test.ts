import text from '../vercel.json?raw'
import { contentSecurityPolicyHeader } from './csp.ts'

// vercel.json cannot read the policy from scripts/csp.ts, so this test keeps the two the same.
const config = JSON.parse(text) as {
  buildCommand: string
  headers: { source: string; headers: { key: string; value: string }[] }[]
}
const site = config.headers.find(({ source }) => source === '/((?!api/).*)')
const values = Object.fromEntries((site?.headers ?? []).map(({ key, value }) => [key, value]))

describe('the headers of the site on Vercel', () => {
  it('send the policy of a build whose API is on the address of the site', () => {
    expect(config.buildCommand).toContain('VITE_API_URL= ')
    expect(values['Content-Security-Policy']).toBe(contentSecurityPolicyHeader(undefined))
  })

  it('stop framing and guessing of types, and turn off what the site does not use', () => {
    expect(values['X-Content-Type-Options']).toBe('nosniff')
    expect(values['X-Frame-Options']).toBe('DENY')
    expect(values['Referrer-Policy']).toBe('no-referrer')
    for (const feature of ['camera', 'microphone', 'geolocation', 'usb']) {
      expect(values['Permissions-Policy'], feature).toContain(`${feature}=()`)
    }
  })
})
