// SPDX-License-Identifier: Apache-2.0
/**
 * The message as the agent reads it (docs/spec/viewers.md, AI): its headers, its body as
 * text and its attachments by name, type and size, never their bytes; an attachment is
 * saved as a file, as Save attachment does. DOM-free but for a
 * message with only an HTML body, whose text the browser takes out. Loaded with the first
 * agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { attachmentFile, hasPlainBody, type Message } from './message'

const PARTS = ['headers', 'body', 'attachments']
/** Save attachment: `<n>` is its place in the attachments part, from 1 */
const SAVES = ['attachment:<n>']

export function emailReader(message: Message): ViewerReader {
  const headers = {
    subject: message.subject,
    from: message.from,
    to: message.to,
    ...(message.cc ? { cc: message.cc } : {}),
    date: message.date,
    ...(message.sent ? { sent: message.sent.toISOString() } : {}),
  }
  return {
    async info() {
      return {
        subject: message.subject,
        from: message.from,
        date: message.date,
        attachments: message.attachments.length,
        parts: PARTS,
        ...(message.attachments.length ? { saves: SAVES } : {}),
      }
    },
    async save(part) {
      const n = Number(/^attachment:(\d+)$/.exec(part)?.[1])
      const attachment = message.attachments[n - 1]
      if (!attachment)
        throw new Error(
          `Unknown part "${part}"; save attachment:<n>, n from 1 to ${message.attachments.length}.`,
        )
      return { file: attachmentFile(message, attachment) }
    },
    async read({ part = 'body' }) {
      if (part === 'headers') return { data: headers }
      if (part === 'attachments')
        return {
          data: message.attachments.map(({ name, mimeType, bytes }) => ({
            name,
            type: mimeType,
            size: bytes.byteLength,
          })),
        }
      if (part === 'body') {
        // plain line breaks, without the trailing ones a message body ends with
        if (hasPlainBody(message) || !message.html)
          return { text: (message.text ?? '').replace(/\r\n?/g, '\n').trimEnd() }
        const { htmlText } = await import('./sanitize')
        return { text: htmlText(message.html) }
      }
      throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
    },
  }
}
