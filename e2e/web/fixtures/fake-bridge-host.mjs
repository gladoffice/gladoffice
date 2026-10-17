// SPDX-License-Identifier: Apache-2.0
// A fake native messaging host for e2e/web/browser-bridge.spec.ts: it stands in for
// `gladoffice bridge-host` and only relays, native frames (stdin/stdout) ⇄ one TCP
// connection to the test (one JSON message per line). Sessions and chunks are the test's.
//
//   node fake-bridge-host.mjs <port> [chrome-extension://<id>/ …]
import { connect } from 'node:net'

const socket = connect(Number(process.argv[2]), '127.0.0.1')
socket.on('error', () => process.exit(1))
socket.on('close', () => process.exit(0))
process.stdin.on('end', () => {
  socket.end()
  process.exit(0)
})

// native frames in: a 32-bit little-endian length, then UTF-8 JSON
let pending = Buffer.alloc(0)
process.stdin.on('data', (data) => {
  pending = Buffer.concat([pending, data])
  while (pending.length >= 4) {
    const length = pending.readUInt32LE(0)
    if (pending.length < 4 + length) break
    socket.write(`${pending.subarray(4, 4 + length).toString('utf8')}\n`)
    pending = pending.subarray(4 + length)
  }
})

// lines in from the test, frames out to the browser
let text = ''
socket.setEncoding('utf8')
socket.on('data', (data) => {
  text += data
  let end
  while ((end = text.indexOf('\n')) >= 0) {
    const line = text.slice(0, end)
    text = text.slice(end + 1)
    if (!line) continue
    const body = Buffer.from(line, 'utf8')
    const head = Buffer.alloc(4)
    head.writeUInt32LE(body.length, 0)
    process.stdout.write(Buffer.concat([head, body]))
  }
})
