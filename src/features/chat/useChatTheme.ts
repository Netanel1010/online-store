import { useCallback, useState } from 'react'

export type ChatTheme = 'dark' | 'light'

const KEY = 'online-store:chat-theme'

function savedTheme(): ChatTheme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
  } catch {
    // Storage can be blocked altogether.
    return 'dark'
  }
}

/** The dark or the light chat window: what this browser chose last, dark until it chooses. */
export function useChatTheme() {
  const [theme, setTheme] = useState(savedTheme)
  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // It holds until the page is reloaded.
    }
  }, [theme])
  return { theme, toggleTheme }
}
