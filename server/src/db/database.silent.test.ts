import { createServer, type Socket } from 'node:net'
import { BSON } from 'mongodb'
import { expect, it } from 'vitest'
import { createDatabase } from './database.ts'

const OP_REPLY = 1
const OP_QUERY = 2004

/** The answer to the driver's handshake: a standalone server that is ready for commands. */
function helloReply(requestId: number) {
  const body = BSON.serialize({
    ok: 1,
    isWritablePrimary: true,
    minWireVersion: 0,
    maxWireVersion: 25,
    maxBsonObjectSize: 16_777_216,
    maxMessageSizeBytes: 48_000_000,
    maxWriteBatchSize: 100_000,
  })
  const head = Buffer.alloc(36)
  head.writeInt32LE(head.length + body.length, 0)
  head.writeInt32LE(requestId, 8)
  head.writeInt32LE(OP_REPLY, 12)
  head.writeInt32LE(1, 32) // one document
  return Buffer.concat([head, body])
}

// The real driver against a server that accepts the connection and then never answers a command,
// as a frozen database does. A stand-in for the driver cannot show that the time limit works.
it('stops waiting for a database that is connected but does not answer', async () => {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => undefined)
    socket.on('data', (data) => {
      // The handshake is an OP_QUERY. Commands such as ping are an OP_MSG, and get no answer.
      if (typeof data === 'string' || data.readInt32LE(12) !== OP_QUERY) return
      socket.write(helloReply(data.readInt32LE(4)))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  const database = createDatabase({
    uri: `mongodb://127.0.0.1:${port}/`,
    dbName: 'shop',
    connectTimeoutMs: 3000,
  })

  try {
    await database.connect()
    const started = Date.now()

    expect(await database.ping()).toBe(false)
    // It waited for the answer (so the connection did work), and gave up after about two seconds.
    expect(Date.now() - started).toBeGreaterThan(1500)
    expect(Date.now() - started).toBeLessThan(4000)
  } finally {
    for (const socket of sockets) socket.destroy()
    server.close()
    await database.close()
  }
}, 8000)
