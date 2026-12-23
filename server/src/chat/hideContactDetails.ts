const EMAIL = /\w[\w.+%-]{0,63}@\w[\w.-]{0,253}\w/g
/** Nine digits or more, as in a phone or a card number. Prices and model numbers are shorter. */
const LONG_NUMBER = /\+?\d(?:[\s().-]{0,2}\d){8,}/g

/** Takes an email address and a phone number out of a text that is kept for improving the assistant. */
export const hideContactDetails = (text: string): string =>
  text.replace(EMAIL, '[אימייל]').replace(LONG_NUMBER, '[מספר]')
