// The API on Vercel: the same Express app as server/src/server.ts runs, as one function.
// `npm run vercel-build` builds server/dist before Vercel packs this file.
import { createApp } from '../server/dist/server/src/app.js'
import { loadConfig } from '../server/dist/server/src/config.js'
import { createDatabase } from '../server/dist/server/src/db/database.js'
import { createJsonLogger } from '../server/dist/server/src/lib/logger.js'

const logger = createJsonLogger()

const config = loadConfig({
  NODE_ENV: 'production',
  // A secret. It is entered in the Vercel project settings, never here.
  MONGODB_URI: process.env.MONGODB_URI,
  MONGODB_DB_NAME: 'online-store',
  // The site on Vercel has the same address as the API, so it does not need to be listed.
  CORS_ORIGINS: 'https://netanel1010.github.io',
  // Vercel replaces X-Forwarded-For with the visitor's address, so there is one proxy to count.
  TRUST_PROXY_HOPS: '1',
  // The assistant behind the chat. Both are entered in the Vercel project settings; without them the
  // chat is off and everything else works.
  CHAT_URL: process.env.CHAT_URL,
  CHAT_PASSWORD: process.env.CHAT_PASSWORD,
  // Where ratings of its answers are kept. Without it the answers are not rated.
  CHAT_FEEDBACK_URL: process.env.CHAT_FEEDBACK_URL,
})

// One database and one app for as long as this instance of the function lives.
const database = createDatabase(config.mongodb)
const app = createApp(config, logger, database)

export default async function handler(req, res) {
  try {
    // Connects on the first request. After that it returns at once.
    await database.connect()
  } catch (error) {
    logger.error(error, { during: 'connect' })
    // The health routes still answer, so it is clear that only the database is missing.
    if (!req.url.startsWith('/api/health')) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(
        JSON.stringify({
          error: { code: 'database_unavailable', message: 'The database is unavailable' },
        }),
      )
      return
    }
  }
  app(req, res)
}
