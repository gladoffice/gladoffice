// SPDX-License-Identifier: Apache-2.0
// Addresses that GFM links without any markup (http, https, ftp, www. and e-mail): a backslash
// before a character of one would stand in the address (docs/spec/docs-markdown-ui.md).
import type { Lexer } from 'marked'
import { writtenAddress } from './markdown-escape'

/** the reader's own recognition of an address at the start of a text, end punctuation and all */
export type AddressReader = Pick<NonNullable<Lexer['options']['tokenizer']>, 'url' | 'autolink'>

interface Address {
  at: number
  text: string
  href: string
}

// an address runs to white space or `<`: no more than that is handed to the reader
function chunkOf(text: string, at = 0): string {
  const chunk = /[^\s<]*/y
  chunk.lastIndex = at
  return chunk.exec(text)![0]
}

/** The addresses of a text, where the reader finds them. */
export function addressesIn(text: string, reader: AddressReader): Address[] {
  const found: Address[] = []
  // the lookbehind keeps a long word without an @ from being searched from each of its letters
  const starts = /(?:https?|ftp):\/\/|www\.|(?<![\w.+-])[\w.+-]+@/gi
  for (let start = starts.exec(text); start; start = starts.exec(text)) {
    const link = reader.url(chunkOf(text, start.index))
    if (!link?.text) continue
    found.push({ at: start.index, text: link.text, href: link.href })
    starts.lastIndex = start.index + link.text.length
  }
  return found
}

/**
 * A text with its addresses written so that each reads back as the same link: as it is where
 * the reader then finds the same address, else as `<https://…>`, else as a link of its own.
 * `marked`: bold, italic or struck text, whose closing marks an address could take for its own;
 * `followed`: more text stands right after this one.
 */
export function writeAddresses(
  text: string,
  reader: AddressReader,
  escape: (text: string) => string,
  { marked, followed }: { marked: boolean; followed: boolean },
): string {
  let end = text.length
  let out = ''
  for (const address of addressesIn(text, reader).reverse()) {
    const after = address.at + address.text.length
    out = escape(text.slice(after, end)) + out
    end = address.at
    const glued = followed && !/\s/.test(text.slice(after))
    // GFM links after white space, a line's start or an opening parenthesis alone; anywhere
    // else these would be formatting there
    const open = !marked && /^$|[\s(]/.test(text.charAt(address.at - 1))
    const plain =
      !glued &&
      (open || !/[*_~]/.test(address.text)) &&
      !/[[\]\\`$>]|&#?\w+;|^_|_@/.test(address.text) &&
      reader.url(chunkOf(address.text + out))?.text === address.text
    out = (plain ? address.text : marksUp(address, reader, escape)) + out
  }
  return escape(text.slice(0, end)) + out
}

function marksUp(
  { text, href }: Address,
  reader: AddressReader,
  escape: (text: string) => string,
): string {
  const angled = `<${text
    .replace(/&(?=#?\w+;)/g, '&amp;')
    .replace(/[`$\\|]/g, (char) => `&#${char.charCodeAt(0)};`)}>`
  // a www. address has no <…> form; with an @ in it, it would read as an e-mail address
  return !text.startsWith('www.') && reader.autolink(angled)?.raw === angled
    ? angled
    : `[${escape(text)}](${writtenAddress(href)})`
}
