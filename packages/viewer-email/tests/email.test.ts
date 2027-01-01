// SPDX-License-Identifier: Apache-2.0
// The Email viewer (docs/spec/viewers.md, Email).
import * as CFB from 'cfb'
import { expect, test } from 'vitest'
import { parseEml } from '../src/mime'
import { parseMsg } from '../src/msg'
import { writeEml } from '../src/eml-write'
import { bodyDocument, htmlText, sanitizeHtml } from '../src/sanitize'
import { hasPlainBody, type Message } from '../src/message'
import { wrapUnits } from '../src/text-pdf'

const crlf = (lines: string[]) => new TextEncoder().encode(lines.join('\r\n'))

test('encoded headers and a quoted-printable body decode', () => {
  const message = parseEml(
    crlf([
      'From: =?UTF-8?B?Sm9zw6kgR2FyY8OtYQ==?= <jose@example.com>',
      'To: "Ann" <ann@example.com>,',
      ' =?ISO-8859-1?Q?Bj=F6rn?= <bjorn@example.com>',
      'Subject: =?utf-8?q?Caf=C3=A9_menu?= =?utf-8?q?_for_today?=',
      'Date: Tue, 10 Nov 2026 09:30:00 +0100',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="utf-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Cr=C3=A8me br=C3=BBl=C3=A9e and a very long line that is wrapped with a soft =',
      'break.',
      '',
    ]),
  )
  expect(message.from).toBe('José García <jose@example.com>')
  expect(message.to).toBe('"Ann" <ann@example.com>, Björn <bjorn@example.com>')
  expect(message.subject).toBe('Café menu for today')
  expect(message.sent?.toISOString()).toBe('2026-11-10T08:30:00.000Z')
  expect(message.text).toBe(
    'Crème brûlée and a very long line that is wrapped with a soft break.\r\n',
  )
  expect(message.attachments).toEqual([])
})

test('a base64 attachment reads whole with line breaks, stray characters, no padding or a cut end', () => {
  const read = (data: string) =>
    [
      ...parseEml(
        crlf([
          'Content-Type: application/octet-stream; name=a.bin',
          'Content-Transfer-Encoding: base64',
          '',
          data,
        ]),
      ).attachments[0]!.bytes,
    ].map((byte) => String.fromCharCode(byte))
  expect(read('SGVs\r\nbG8=\r\n').join('')).toBe('Hello')
  expect(read('SGVsbG8').join('')).toBe('Hello')
  expect(read('SGVs!*bG8=').join('')).toBe('Hello')
  expect(read('SGVsb').join('')).toBe('Hel')
  // bytes that are not ASCII beside it change nothing
  expect(read('SGVsbG8=\u00e9').join('')).toBe('Hello')
})

test('multipart bodies and attachments keep their original line endings', () => {
  const encode = new TextEncoder()
  const file = 'one\ntwo\r\nthree\n'
  const message = parseEml(
    encode.encode(
      [
        'Content-Type: multipart/mixed; boundary=part',
        '',
        '--part',
        'Content-Type: text/plain; charset=windows-1252',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        'Price\n=8010',
        '--part',
        'Content-Type: text/plain',
        'Content-Disposition: attachment; filename=list.txt',
        '',
        file,
        '--part--',
      ].join('\n'),
    ),
  )
  expect(message.text).toBe('Price\n€10')
  expect([...message.attachments[0]!.bytes]).toEqual([...encode.encode(file)])
})

const multipart = crlf([
  'From: ann@example.com',
  'To: bob@example.com',
  'Subject: Report',
  'Content-Type: multipart/mixed; boundary="outer"',
  '',
  'This is a multi-part message.',
  '--outer',
  'Content-Type: multipart/related; boundary=rel',
  '',
  '--rel',
  'Content-Type: multipart/alternative; boundary="alt"',
  '',
  '--alt',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Hello Bob',
  '--alt',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Hello <b>Bob</b></p><img src="cid:logo@x">',
  '--alt--',
  '--rel',
  'Content-Type: image/png',
  'Content-ID: <logo@x>',
  'Content-Transfer-Encoding: base64',
  '',
  'iVBORw0K',
  '--rel--',
  '--outer',
  'Content-Type: application/pdf; name="report.pdf"',
  'Content-Disposition: attachment; filename="report.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0x',
  'LjQK',
  '--outer',
  'Content-Type: text/csv',
  "Content-Disposition: attachment; filename*=utf-8''r%C3%A9sum%C3%A9.csv",
  '',
  'a,b',
  '--outer--',
  '',
])

test('a multipart message lists its attachments', () => {
  const message = parseEml(multipart)
  expect(message.text).toBe('Hello Bob')
  expect(message.html).toContain('<b>Bob</b>')
  expect(message.attachments.map((a) => [a.name, a.mimeType])).toEqual([
    ['report.pdf', 'application/pdf'],
    ['résumé.csv', 'text/csv'],
  ])
  expect(new TextDecoder().decode(message.attachments[0]!.bytes)).toBe('%PDF-1.4\n')
  expect(message.inline.map((a) => a.contentId)).toEqual(['logo@x'])
})

test('HTML bodies lose scripts and remote pictures', async () => {
  const message = parseEml(multipart)
  const clean = await sanitizeHtml(
    `${message.html}<script>alert(1)</script><img src="https://tracker.example/p.gif">` +
      `<img src="x" onerror="alert(2)"><div style="background:url(http://x/y.png)">z</div>` +
      `<a href="https://example.com/">link</a><link rel="stylesheet" href="https://x/s.css">` +
      `<style>body{background:url('https://x/b.png')}</style><iframe src="https://x"></iframe>`,
    message.inline,
  )
  expect(clean).not.toMatch(
    /<script|onerror|tracker\.example|http:\/\/x|https:\/\/x|<link|<iframe/i,
  )
  // the cid picture resolves to the message's own part
  expect(clean).toContain('src="data:image/png;base64,iVBORw0K"')
  // a link stays, opening in a new tab only on a click
  expect(clean).toMatch(/<a [^>]*href="https:\/\/example.com\/"/)
  expect(clean).toContain('target="_blank"')
  expect(clean).toContain('rel="noopener noreferrer"')
  // the frame's own policy is the second wall
  const page = bodyDocument(clean)
  expect(page).toContain("default-src 'none'")
  expect(page).not.toContain('script-src')
  // the ring of a page that is a Tab stop (the content page makes one that scrolls so)
  expect(page).toContain('html:focus-visible::after')
})

/** a little msg file: the compound file Outlook writes, with MAPI property streams */
function msgFile(): Uint8Array {
  const utf16 = (text: string) => {
    const bytes = new Uint8Array(text.length * 2 + 2)
    for (let i = 0; i < text.length; i++) {
      bytes[i * 2] = text.charCodeAt(i) & 0xff
      bytes[i * 2 + 1] = text.charCodeAt(i) >> 8
    }
    return bytes
  }
  const properties = (header: number, entries: [tag: number, value: bigint][]) => {
    const bytes = new Uint8Array(header + entries.length * 16)
    const view = new DataView(bytes.buffer)
    entries.forEach(([tag, value], i) => {
      view.setUint32(header + i * 16, tag, true)
      view.setUint32(header + i * 16 + 4, 6, true)
      view.setBigUint64(header + i * 16 + 8, value, true)
    })
    return bytes
  }
  const cfb = CFB.utils.cfb_new()
  const add = (path: string, bytes: Uint8Array) => CFB.utils.cfb_add(cfb, path, bytes as never)
  // FILETIME of 2026-11-10T08:30:00Z
  const filetime = BigInt(Date.UTC(2026, 10, 10, 8, 30)) * 10000n + 116444736000000000n
  add('/__properties_version1.0', properties(32, [[0x00390040, filetime]]))
  add('/__substg1.0_0037001F', utf16('Quarterly numbers ✓'))
  add('/__substg1.0_0C1A001F', utf16('Ann Lee'))
  add('/__substg1.0_5D01001F', utf16('ann@example.com'))
  add('/__substg1.0_0E04001F', utf16('Bob Stone'))
  add('/__substg1.0_1000001F', utf16('See the sheet.\r\nAnn'))
  add('/__substg1.0_10130102', new TextEncoder().encode('<p>See the <i>sheet</i>.</p>'))
  add('/__recip_version1.0_#00000000/__properties_version1.0', properties(8, [[0x0c150003, 1n]]))
  add('/__recip_version1.0_#00000000/__substg1.0_3001001F', utf16('Bob Stone'))
  add('/__recip_version1.0_#00000000/__substg1.0_39FE001F', utf16('bob@example.com'))
  add('/__recip_version1.0_#00000001/__properties_version1.0', properties(8, [[0x0c150003, 2n]]))
  add('/__recip_version1.0_#00000001/__substg1.0_3001001F', utf16('Cy'))
  add('/__recip_version1.0_#00000001/__substg1.0_39FE001F', utf16('cy@example.com'))
  add('/__attach_version1.0_#00000000/__properties_version1.0', properties(8, [[0x37050003, 1n]]))
  add('/__attach_version1.0_#00000000/__substg1.0_3707001F', utf16('numbers.csv'))
  add('/__attach_version1.0_#00000000/__substg1.0_370E001F', utf16('text/csv'))
  add('/__attach_version1.0_#00000000/__substg1.0_37010102', new TextEncoder().encode('q,n\n1,2\n'))
  return new Uint8Array(CFB.write(cfb, { type: 'array' }) as ArrayLike<number>)
}

test('a msg gives its headers, body and attachments', async () => {
  const message = await parseMsg(msgFile())
  expect(message.subject).toBe('Quarterly numbers ✓')
  expect(message.from).toBe('Ann Lee <ann@example.com>')
  expect(message.to).toBe('Bob Stone <bob@example.com>')
  expect(message.cc).toBe('Cy <cy@example.com>')
  expect(message.sent?.toISOString()).toBe('2026-11-10T08:30:00.000Z')
  expect(message.text).toBe('See the sheet.\r\nAnn')
  expect(message.html).toBe('<p>See the <i>sheet</i>.</p>')
  expect(message.attachments).toHaveLength(1)
  expect(message.attachments[0]!.name).toBe('numbers.csv')
  expect(message.attachments[0]!.mimeType).toBe('text/csv')
  expect(new TextDecoder().decode(message.attachments[0]!.bytes)).toBe('q,n\n1,2\n')
})

test('a msg saves as an eml that parses to the same message', async () => {
  const message = await parseMsg(msgFile())
  const again = parseEml(writeEml(message))
  expect(again.subject).toBe(message.subject)
  expect(again.from).toBe(message.from)
  expect(again.to).toBe(message.to)
  expect(again.cc).toBe(message.cc)
  expect(again.sent?.getTime()).toBe(message.sent?.getTime())
  expect(again.text).toBe(message.text)
  expect(again.html).toBe(message.html)
  expect(again.attachments).toEqual(message.attachments)
})

test('multiparts nested past 32 levels stop there and open fast', () => {
  // a 1 MB message nested 20,000 deep re-scanned every level took minutes
  const depth = 20000
  const open = Array.from(
    { length: depth },
    (_, i) => `Content-Type: multipart/mixed; boundary="b${i}"\r\n\r\n--b${i}\r\n`,
  )
  const close = Array.from({ length: depth }, (_, i) => `\r\n--b${depth - 1 - i}--\r\n`)
  const shallow = [
    'Content-Type: multipart/mixed; boundary="s"',
    '',
    '--s',
    'Content-Type: text/plain',
    '',
    'hello',
    '--s--',
    '',
  ].join('\r\n')
  const deep = new TextEncoder().encode(
    `From: a@b.c\r\nSubject: deep\r\n${open.join('')}Content-Type: text/plain\r\n\r\nlost${close.join('')}`,
  )
  // Only the parse is timed, by the wall clock around the call; the fastest of up to
  // three runs counts, so a busy machine does not fail it (a whole-process CPU count
  // also counted other threads). The parse takes under a second; uncapped it takes minutes.
  let fastest = Infinity
  let message = parseEml(deep)
  for (let run = 0; run < 3 && fastest >= 2000; run++) {
    const started = performance.now()
    message = parseEml(deep)
    fastest = Math.min(fastest, performance.now() - started)
  }
  expect(message.subject).toBe('deep')
  expect(message.text).toBeUndefined()
  // Hang guard: under a second capped, minutes uncapped
  expect(fastest).toBeLessThan(2000)
  // a message nested a little stays whole
  expect(parseEml(new TextEncoder().encode(`Subject: s\r\n${shallow}`)).text).toBe('hello')
})

test('every body part of a mixed message is kept in order', () => {
  const message = parseEml(
    crlf([
      'Subject: Directions',
      'Content-Type: multipart/mixed; boundary="m"',
      '',
      '--m',
      'Content-Type: multipart/alternative; boundary="a"',
      '',
      '--a',
      'Content-Type: text/plain',
      '',
      'Here is the map.',
      '--a',
      'Content-Type: text/html',
      '',
      '<p>Here is the <b>map</b>.</p>',
      '--a--',
      '--m',
      'Content-Type: image/jpeg',
      'Content-Disposition: inline; filename="map.jpg"',
      '',
      'jpeg',
      '--m',
      'Content-Type: text/plain',
      '',
      'Park <behind> the shop.',
      '--m--',
      '',
    ]),
  )
  expect(message.text).toBe('Here is the map.\n\nPark <behind> the shop.')
  expect(message.html).toBe(
    '<p>Here is the <b>map</b>.</p>' +
      '<pre style="white-space:pre-wrap;font:inherit">Park &lt;behind&gt; the shop.</pre>',
  )
  // a plain part before an HTML-only one goes into the HTML body, and the plain body,
  // which would miss the HTML one, is dropped
  const plainThenHtml = parseEml(
    crlf([
      'Content-Type: multipart/mixed; boundary="m"',
      '',
      '--m',
      'Content-Type: text/plain',
      '',
      'Intro',
      '--m',
      'Content-Type: text/html',
      '',
      '<p>Table</p>',
      '--m--',
      '',
    ]),
  )
  expect(plainThenHtml.html).toContain('Intro</pre><p>Table</p>')
  expect(plainThenHtml.text).toBeUndefined()
  // a blank plain version is none: a plain footer after it cannot stand for the whole body
  const blankThenFooter = parseEml(
    crlf([
      'Content-Type: multipart/mixed; boundary="m"',
      '',
      '--m',
      'Content-Type: multipart/alternative; boundary="a"',
      '',
      '--a',
      'Content-Type: text/plain',
      '',
      ' ',
      '--a',
      'Content-Type: text/html',
      '',
      '<p>The news</p>',
      '--a--',
      '--m',
      'Content-Type: text/plain',
      '',
      'Unsubscribe',
      '--m--',
      '',
    ]),
  )
  expect(blankThenFooter.text).toBeUndefined()
  expect(blankThenFooter.html).toContain('<p>The news</p><pre')
})

test('a Content-ID part the body does not show is an attachment', async () => {
  const message = parseEml(
    crlf([
      'Content-Type: multipart/mixed; boundary="m"',
      '',
      '--m',
      'Content-Type: text/html',
      '',
      '<p>Logo:</p><img src="cid:logo@x"> <a href="cid:contract@x">the contract</a>',
      '--m',
      'Content-Type: image/png',
      'Content-ID: <logo@x>',
      'Content-Disposition: attachment; filename="logo.png"',
      'Content-Transfer-Encoding: base64',
      '',
      'iVBORw0K',
      '--m',
      'Content-Type: application/pdf; name="contract.pdf"',
      'Content-ID: <contract@x>',
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0x',
      '--m--',
      '',
    ]),
  )
  expect(message.attachments.map((a) => a.name)).toEqual(['logo.png', 'contract.pdf'])
  expect(message.inline).toEqual([])
  // the picture marked as an attachment still shows in the body
  const clean = await sanitizeHtml(message.html!, [...message.inline, ...message.attachments])
  expect(clean).toContain('src="data:image/png;base64,iVBORw0K"')
})

test('the PDF of an HTML-only table keeps its cells apart', () => {
  const table = '<table><tr><td>2</td><td>15.00</td></tr><tr><td>1</td><td>3.50</td></tr></table>'
  expect(htmlText(table)).toBe('2\t15.00\n1\t3.50')
  // end tags HTML lets a table leave out
  expect(htmlText('<table><tr><td>2<td>15.00<tr><td>1<td>3.50</table>')).toBe('2\t15.00\n1\t3.50')
  // a blank plain version gives way to the HTML text
  expect(hasPlainBody({ text: ' \r\n' } as Message)).toBe(false)
  expect(hasPlainBody({ text: 'Hi' } as Message)).toBe(true)
})

test('a long address after other text wraps inside the page', () => {
  const url = `https://example.com/${'x'.repeat(30)}`
  const lines = wrapUnits(['Download:', ' ', url], () => 1, 20, true)
  expect(lines).toEqual(['Download: ', url.slice(0, 20), url.slice(20, 40), url.slice(40)])
})
