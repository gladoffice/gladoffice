// SPDX-License-Identifier: Apache-2.0
/**
 * Save As PDF for a message (docs/spec/viewers.md, Email): its headers and its body as
 * text (the plain body, else the text of the HTML body) with the names of its attachments,
 * through the small text PDF writer. Loaded only on Save As PDF.
 */
import type { Message } from './message'
import { textPdf, type PdfBlock } from './text-pdf'

export interface PdfLabels {
  from: string
  to: string
  cc: string
  date: string
  attachments: string
  noSubject: string
}

/** the text of an HTML body: blocks and line breaks become new lines */
export function htmlText(html: string): string {
  const marked = html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table|pre)>/gi, '$&\n')
  const text = new DOMParser().parseFromString(marked, 'text/html').body.textContent ?? ''
  return text
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function messageBlocks(message: Message, labels: PdfLabels, date: string): PdfBlock[] {
  const blocks: PdfBlock[] = [{ kind: 'title', text: message.subject || labels.noSubject }]
  const rows: [string, string][] = [
    [labels.from, message.from],
    [labels.to, message.to],
    [labels.cc, message.cc],
    [labels.date, date],
  ]
  for (const [label, value] of rows)
    if (value) blocks.push({ kind: 'label', text: `${label}: ${value}` })
  if (message.attachments.length)
    blocks.push({
      kind: 'label',
      text: `${labels.attachments}: ${message.attachments.map((a) => a.name).join(', ')}`,
    })
  blocks.push({ kind: 'rule' })
  const body = message.text ?? (message.html ? htmlText(message.html) : '')
  blocks.push({ kind: 'text', text: body.trimEnd() })
  return blocks
}

export function emailPdf(
  message: Message,
  labels: PdfLabels,
  date: string,
  options: { standardFonts?: boolean } = {},
): Promise<Uint8Array> {
  return textPdf(messageBlocks(message, labels, date), { title: message.subject, ...options })
}
