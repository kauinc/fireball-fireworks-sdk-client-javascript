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
  it('uses WebSockets only', () => {
    const opts = buildHubConnectionOptions()
    assert.equal(opts.transport, signalR.HttpTransportType.WebSockets)
  })

  // Regression: skipNegotiation leaves connectionId empty (it only comes from the
  // /negotiate response), so authenticate was sent with ConnectionId "" and the
  // server could not reply or run the operator verify-token step.
  it('keeps negotiate enabled (connectionId comes from the negotiate response)', () => {
    assert.notEqual(buildHubConnectionOptions().skipNegotiation, true)
  })

  it('SignalRMessenger.connect performs /negotiate before the WebSocket', async () => {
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
      assert.ok(
        seen.some((r) => r === 'POST /messages/messages/negotiate'),
        `expected a negotiate request, saw: ${seen}`,
      )
    } finally {
      server.close()
    }
  })
})
