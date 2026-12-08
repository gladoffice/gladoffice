// SPDX-License-Identifier: Apache-2.0
// The Email viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import type { Message } from '../src/message'
import { emailReader } from '../src/reader'

const message = (extra: Partial<Message> = {}): Message => ({
  subject: 'Quarterly numbers',
  from: 'Ann <ann@example.com>',
  to: 'Bob <bob@example.com>',
  cc: '',
  date: 'Tue, 10 Nov 2026 09:30:00 +0100',
  sent: new Date('2026-11-10T08:30:00Z'),
  text: 'Hello Bob,\nthe numbers are attached.',
  attachments: [
    { name: 'q3.xlsx', mimeType: 'application/vnd.ms-excel', bytes: new Uint8Array(1234) },
  ],
  inline: [{ name: 'logo.png', mimeType: 'image/png', bytes: new Uint8Array(9), contentId: 'l' }],
  ...extra,
})

test('the reader describes the file and reads each part', async () => {
  const reader = emailReader(message())
  expect(await reader.info()).toMatchObject({
    subject: 'Quarterly numbers',
    from: 'Ann <ann@example.com>',
    attachments: 1,
    parts: ['headers', 'body', 'attachments'],
  })
  expect((await reader.read({ part: 'headers', limit: 20_000 })).data).toEqual({
    subject: 'Quarterly numbers',
    from: 'Ann <ann@example.com>',
    to: 'Bob <bob@example.com>',
    date: 'Tue, 10 Nov 2026 09:30:00 +0100',
    sent: '2026-11-10T08:30:00.000Z',
  })
  expect(await reader.read({ part: 'body', limit: 20_000 })).toEqual({
    text: 'Hello Bob,\nthe numbers are attached.',
  })
  // a plain body reads with plain line breaks and without its trailing ones
  const crlf = emailReader(message({ text: 'Hello Bob,\r\nthe numbers are in.\r\n' }))
  expect((await crlf.read({ part: 'body', limit: 20_000 })).text).toBe(
    'Hello Bob,\nthe numbers are in.',
  )
  // an HTML-only body reads as its text
  const html = emailReader(message({ text: undefined, html: '<p>Hi <b>Bob</b></p><p>Bye</p>' }))
  expect((await html.read({ part: 'body', limit: 20_000 })).text).toBe('Hi Bob\nBye')
  await expect(reader.read({ part: 'raw', limit: 20_000 })).rejects.toThrow(/attachments/)
})

test('the attachment list has names and sizes, never bytes', async () => {
  const { data } = await emailReader(message()).read({ part: 'attachments', limit: 20_000 })
  expect(data).toEqual([{ name: 'q3.xlsx', type: 'application/vnd.ms-excel', size: 1234 }])
  expect(JSON.stringify(data)).not.toMatch(/bytes|"0":/)
})

test('the reader saves an attachment by its place in the list, as Save attachment does', async () => {
  const reader = emailReader(message())
  expect(await reader.info()).toMatchObject({ saves: ['attachment:<n>'] })
  const { file } = await reader.save!('attachment:1')
  expect(file).toMatchObject({
    name: 'q3.xlsx',
    mimeType: 'application/vnd.ms-excel',
    lastModified: Date.parse('2026-11-10T08:30:00Z'),
  })
  expect(file.bytes.byteLength).toBe(1234)
  await expect(reader.save!('attachment:2')).rejects.toThrow(/from 1 to 1/)
  await expect(reader.save!('attachment:0')).rejects.toThrow(/attachment:<n>/)
  // the inline pictures of an HTML body are not attachments
  expect(await emailReader(message({ attachments: [] })).info()).not.toHaveProperty('saves')
})
