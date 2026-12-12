// SPDX-License-Identifier: Apache-2.0
/**
 * The code layer's page for `--run-code` (docs/spec/code-layer.md, 8, Headless rendering):
 * what the content origin serves as `code.html`, answered from memory at the CLI page's
 * content origin (CONTENT_PAGE): the same bundles, the code page's policy with the CLI's
 * page as its only frame ancestor, and a receiver that takes the port from that page only.
 */
import { createHash } from 'node:crypto'
import { SECURE_PAGE, type PageFile, type PageFiles } from './formats/diagrams'
import { codePageScript } from './resources'

const APP = new URL(SECURE_PAGE).origin

// receive.js's checks, for the one page that frames this one: its parent, that page, once
const RECEIVER = `;(function () {
  if (parent === self) return
  addEventListener('message', function receive(event) {
    var data = event.data
    if (event.source !== parent || event.origin !== ${JSON.stringify(APP)}) return
    if (!data || data.type !== 'gladoffice-content') return
    removeEventListener('message', receive)
    gladofficeCode.answerParent(data, event.ports)
  })
  parent.postMessage({ type: 'gladoffice-content-ready' }, '*')
})()`

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

/** The page and its headers around `script` (the bundle of `frame.ts` with its worker). */
export function codePageFile(script: string): PageFile {
  const scripts = [script.replace(/<\/(script)/gi, '<\\/$1'), RECEIVER]
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>GladOffice</title></head><body>' +
    scripts.map((s) => `<script>${s}</script>`).join('') +
    '</body></html>'
  return {
    type: 'text/html; charset=utf-8',
    bytes: new TextEncoder().encode(html),
    headers: {
      // the content origin's code page policy (apps/web/config/usercontent.ts, `code`)
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; " +
        "font-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; " +
        `script-src ${scripts.map(sha256).join(' ')} blob:; frame-ancestors ${APP}; sandbox allow-scripts`,
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  }
}

/** The CLI page's content origin: `code.html` and nothing else. */
export const codePage: PageFiles = async (path) =>
  path === '/code.html' ? codePageFile(await codePageScript()) : undefined
