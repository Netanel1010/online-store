/**
 * Whether this build of the site has the chat. It is off unless the build says `VITE_CHAT=on`, so the
 * code can be on the site before the assistant is ready, and one setting takes the chat away.
 */
export const chatEnabled = (): boolean => import.meta.env.VITE_CHAT === 'on'
