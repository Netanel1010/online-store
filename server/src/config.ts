import { z } from 'zod'
import { readChatConfig, type ChatConfig } from './chat/config.ts'

const DEV_CORS_ORIGINS = 'http://localhost:5173,http://localhost:4173'

const isOrigin = (value: string) => URL.canParse(value) && new URL(value).origin === value

// A placeholder for an unset variable (`MONGODB_URI=` in a copied .env) counts as unset.
const emptyIsUnset = (value: string | undefined) => (value === '' ? undefined : value)

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGINS: z
    .string()
    .default(DEV_CORS_ORIGINS)
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .refine((origins) => origins.every(isOrigin), {
      message: 'must be origins like https://example.com, without a path or a trailing slash',
    }),
  // The message of a failed check never repeats the value: a connection string holds a password.
  MONGODB_URI: z
    .string()
    .trim()
    .optional()
    .transform(emptyIsUnset)
    .refine((uri) => uri === undefined || /^mongodb(\+srv)?:\/\//.test(uri), {
      message: 'must start with mongodb:// or mongodb+srv://',
    }),
  MONGODB_DB_NAME: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,38}$/, {
      message: 'must be 1 to 38 letters, digits, underscores or hyphens',
    })
    .default('online-store'),
  MONGODB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),
  // How many proxies stand between the internet and the server (see Config.trustProxyHops).
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
})

export interface Config {
  nodeEnv: 'development' | 'test' | 'production'
  port: number
  /** Browser origins that may call the API. */
  corsOrigins: string[]
  /**
   * How many proxies sit in front of the server, so that `req.ip` is the visitor and not the proxy.
   * On Render a request passes Cloudflare and then Render's load balancer: 2. With too few, every
   * visitor looks like the proxy and shares one rate limit; with too many, a visitor could name any
   * address in `X-Forwarded-For` and escape it. Locally there is no proxy: 0.
   */
  trustProxyHops: number
  /** The database connection, or null when no `MONGODB_URI` is set (development and test only). */
  mongodb: MongoConfig | null
  /** The assistant behind the chat, or null when it is not set up (the store works without it). */
  chat: ChatConfig | null
  /** Why a chat, or its feedback, that was set up is off. For the log: it never holds a value. */
  chatProblem?: string
}

export interface MongoConfig {
  /** Holds the password: never log it or put it in a response. */
  uri: string
  dbName: string
  /** How long to look for a reachable server before giving up. */
  connectTimeoutMs: number
}

/**
 * Reads and validates the environment once, at startup, so a wrong value stops the server with a
 * clear message instead of failing later at the first request.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env)
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`)
  }
  const {
    NODE_ENV,
    PORT,
    CORS_ORIGINS,
    MONGODB_URI,
    MONGODB_DB_NAME,
    MONGODB_CONNECT_TIMEOUT_MS,
    TRUST_PROXY_HOPS,
  } = result.data

  // The development defaults are the local Vite servers. They must never be what a deployed API
  // silently falls back to, so production has to name its frontend.
  if (NODE_ENV === 'production' && env.CORS_ORIGINS === undefined) {
    throw new Error('Invalid environment configuration:\nCORS_ORIGINS is required in production')
  }

  // Elsewhere the API can run without a database, so working on the frontend or on routes that do
  // not need data takes no MongoDB. A deployed API without one would be broken, so it must say so.
  if (NODE_ENV === 'production' && MONGODB_URI === undefined) {
    throw new Error('Invalid environment configuration:\nMONGODB_URI is required in production')
  }

  const { chat, problem: chatProblem } = readChatConfig(env)

  return {
    nodeEnv: NODE_ENV,
    port: PORT,
    corsOrigins: CORS_ORIGINS,
    trustProxyHops: TRUST_PROXY_HOPS ?? (NODE_ENV === 'production' ? 2 : 0),
    mongodb:
      MONGODB_URI === undefined
        ? null
        : {
            uri: MONGODB_URI,
            dbName: MONGODB_DB_NAME,
            connectTimeoutMs: MONGODB_CONNECT_TIMEOUT_MS,
          },
    chat,
    ...(chatProblem && { chatProblem }),
  }
}
