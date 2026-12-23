interface ImportMetaEnv {
  /** Base URL of the API, without a trailing slash. See src/lib/api.ts. */
  readonly VITE_API_URL?: string
  /** `on` puts the chat with the AI assistant on the site. See src/features/chat/enabled.ts. */
  readonly VITE_CHAT?: string
}
