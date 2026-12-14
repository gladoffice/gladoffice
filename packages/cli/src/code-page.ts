// SPDX-License-Identifier: Apache-2.0
/**
 * The code layer's page for `--run-code` (docs/spec/code-layer.md, 8, Headless rendering):
 * what the content origin serves as `code.html`, answered from memory at the CLI page's
 * content origin: the same bundles, policy and receiver as the app's (code/page-policy.mjs),
 * with the CLI's page as the only app and frame ancestor.
 */
import { createHash } from 'node:crypto'
import {
  CODE_PAGE_POLICY,
  CODE_PAGE_SHOW,
  CODE_SCRIPT_SOURCES,
  contentReceiver,
} from '@gladoffice/artboard/code/page-policy.mjs'
import { SECURE_PAGE, type PageFile, type PageFiles } from './formats/diagrams'
import { codePageScript } from './resources'

const APP = new URL(SECURE_PAGE).origin

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

/** The page and its headers around `script` (the bundle of `frame.ts` with its worker). */
export function codePageFile(script: string): PageFile {
  const scripts = [
    script.replace(/<\/(script)/gi, '<\\/$1'),
    contentReceiver([APP], CODE_PAGE_SHOW),
  ]
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>GladOffice</title></head><body>' +
    scripts.map((s) => `<script>${s}</script>`).join('') +
    '</body></html>'
  return {
    type: 'text/html; charset=utf-8',
    bytes: new TextEncoder().encode(html),
    headers: {
      'Content-Security-Policy': `${CODE_PAGE_POLICY}; script-src ${scripts.map(sha256).join(' ')} ${CODE_SCRIPT_SOURCES}; frame-ancestors ${APP}; sandbox allow-scripts`,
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
