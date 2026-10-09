// SPDX-License-Identifier: Apache-2.0
import type { Extension } from '@codemirror/state'

export type Syntax =
  | 'markdown'
  | 'html'
  | 'css'
  | 'javascript'
  | 'typescript'
  | 'json'
  | 'xml'
  | 'yaml'
  | 'python'
  | 'plain'

const byExtension: Record<string, Syntax> = {
  md: 'markdown',
  markdown: 'markdown',
  html: 'html',
  htm: 'html',
  css: 'css',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  xml: 'xml',
  svg: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  py: 'python',
}

/** Syntaxes in menu order; plain text's name is translated, the rest are proper names. */
export const syntaxNames: Record<Exclude<Syntax, 'plain'>, string> = {
  markdown: 'Markdown',
  html: 'HTML',
  css: 'CSS',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
  xml: 'XML',
  yaml: 'YAML',
  python: 'Python',
}

export const extensionOf = (name: string) =>
  name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''

export function syntaxFor(name: string): Syntax {
  return byExtension[extensionOf(name)] ?? 'plain'
}

/** Each language pack is its own lazy chunk; plain text needs none. */
export async function loadSyntax(syntax: Syntax, name: string): Promise<Extension | null> {
  const jsx = /x$/.test(extensionOf(name))
  switch (syntax) {
    case 'markdown':
      return (await import('@codemirror/lang-markdown')).markdown()
    case 'html':
      return (await import('@codemirror/lang-html')).html()
    case 'css':
      return (await import('@codemirror/lang-css')).css()
    case 'javascript':
    case 'typescript':
      return (await import('@codemirror/lang-javascript')).javascript({
        jsx,
        typescript: syntax === 'typescript',
      })
    case 'json':
      return (await import('@codemirror/lang-json')).json()
    case 'xml':
      return (await import('@codemirror/lang-xml')).xml()
    case 'yaml':
      return (await import('@codemirror/lang-yaml')).yaml()
    case 'python':
      return (await import('@codemirror/lang-python')).python()
    default:
      return null
  }
}
