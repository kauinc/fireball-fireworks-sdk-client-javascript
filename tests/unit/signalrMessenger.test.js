import assert from 'node:assert/strict'
import http from 'node:http'
import { describe, it } from 'node:test'
import * as signalR from '@microsoft/signalr'
import {
  buildHubConnectionOptions,
  SignalRMessenger,
} from '../../src/messenger/SignalRMessenger.js'

/** Local server that records every HTTP request / WS upgrade, then refuses the upgrade. */
function startRecordingServer() {
  const seen = []
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url.split('?')[0]}`)
    res.statusCode = 404
    res.end()
  })
  server.on('upgrade', (req, socket) => {
    seen.push(`UPGRADE ${req.url.split('?')[0]}`)
    socket.destroy()
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, seen, port: server.address().port }),
    )
  })
}

describe('SignalRMessenger connection options', () => {
  it('uses WebSockets only and skips negotiate', () => {
    const opts = buildHubConnectionOptions()
    assert.equal(opts.transport, signalR.HttpTransportType.WebSockets)
    assert.equal(opts.skipNegotiation, true)
  })

  it('opens the WebSocket directly without a /negotiate request', async () => {
    const { server, seen, port } = await startRecordingServer()
    try {
      const connection = new signalR.HubConnectionBuilder()
        .withUrl(`http://127.0.0.1:${port}/messages/messages?x=1`, buildHubConnectionOptions())
        .withAutomaticReconnect(false)
        .configureLogging(signalR.LogLevel.None)
        .build()
      await assert.rejects(connection.start())
      assert.ok(seen.some((r) => r.startsWith('UPGRADE ')), `no upgrade in ${seen}`)
      assert.ok(
        !seen.some((r) => r.includes('negotiate')),
        `negotiate was requested: ${seen}`,
      )
    } finally {
      server.close()
    }
  })

  it('control: without skipNegotiation the client does request /negotiate', async () => {
    const { server, seen, port } = await startRecordingServer()
    try {
      const connection = new signalR.HubConnectionBuilder()
        .withUrl(`http://127.0.0.1:${port}/messages/messages`, {
          transport: signalR.HttpTransportType.WebSockets,
        })
        .withAutomaticReconnect(false)
        .configureLogging(signalR.LogLevel.None)
        .build()
      await assert.rejects(connection.start())
      assert.ok(seen.some((r) => r.includes('negotiate')))
    } finally {
      server.close()
    }
  })

  it('SignalRMessenger.connect fails with the server error and no negotiate', async () => {
    const { server, seen, port } = await startRecordingServer()
    try {
      const messenger = new SignalRMessenger({
        getSession: () => ({ environment: 'test', operatorId: 'op', gameId: 'g' }),
        delay: async () => {},
        isNetworkConnected: () => true,
      })
      await assert.rejects(
        messenger.connect(`http://127.0.0.1:${port}/messages/messages`, 'tok-1'),
      )
      assert.ok(!seen.some((r) => r.includes('negotiate')), `seen: ${seen}`)
    } finally {
      server.close()
    }
  })
})
