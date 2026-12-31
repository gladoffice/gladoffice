// SPDX-License-Identifier: Apache-2.0
// The app's two schemes (docs/spec/desktop-electron.md, Security model and Loading code under
// the app scheme). Plain Node and fetch types, so the tests run without Electron.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { contentType } from '@gladoffice/web/config/static-headers'

export const APP_HOST = 'gladoffice'
const CONTENT_HOST = 'localhost'

// on every response, workers and their chunks too: a module worker of an isolated page
// fails to start when its script or any module it imports lacks them
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  // as the web build's _headers
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
}

// Tauri's IPC and its Windows address of the content scheme mean nothing in Electron
const TAURI_SOURCES = new Set([
  'ipc:',
  'http://ipc.localhost',
  'http://gladoffice-content.localhost',
])

/** the web build's own (apps/web/public/_headers; serve.test.ts compares them) */
const TRUSTED_TYPES =
  "require-trusted-types-for 'script'; trusted-types svelte-html svelte-trusted-html dompurify ProseMirrorClipboard default tiptap univer-ui univer-docs-ui univer-sheets-ui modern-screenshot html2canvas"

/**
 * The apps' CSP (`siteCsp(BASE_CSP, …)`, scripts/app-web.mjs) without Tauri's sources, framed
 * by the app only and with Trusted Types enforced, as the web build's _headers says.
 */
export function desktopCsp(csp: string): string {
  const parts = csp.split(';').map((part) => {
    const sources = part
      .trim()
      .split(/\s+/)
      .filter((source) => !TAURI_SOURCES.has(source))
    // our sites' files answered from disk (desktop.md, Offline mode)
    if (sources.some((source) => source.startsWith('https://'))) sources.push('gladoffice-offline:')
    return sources.join(' ')
  })
  if (!parts.some((part) => part.startsWith('frame-ancestors')))
    parts.push("frame-ancestors 'self'")
  return [...parts, TRUSTED_TYPES].join('; ')
}

/** `csp` with the hash of each inline script in `html`, as Tauri added them to its pages */
function withInlineScripts(csp: string, html: string): string {
  const hashes = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(([, body]) => `'sha256-${createHash('sha256').update(body!).digest('base64')}'`)
    .join(' ')
  if (!hashes) return csp
  return csp.replace(
    /(^|;\s*)(script-src\b[^;]*)/,
    (_, lead: string, part: string) => `${lead}${part} ${hashes}`,
  )
}

/** `path` under `root`, or null when it leaves it (dot segments, a symlink). */
async function inside(root: string, path: string): Promise<string | null> {
  const file = resolve(root, `.${path}`)
  if (file !== root && !file.startsWith(root + sep)) return null
  return (await linkedOut(root, file)) ? null : file
}

/** Whether `file`, a path under `root`, is a link (or under one) to a place outside it. */
async function linkedOut(root: string, file: string): Promise<boolean> {
  try {
    const [real, realRoot] = await Promise.all([realpath(file), realpath(root)])
    return real !== realRoot && !real.startsWith(realRoot + sep)
  } catch {
    return false
  }
}

const notFound = (headers: Record<string, string>) => new Response(null, { status: 404, headers })

/** A single `bytes=` range of a file of `size` bytes: [start, end], 'bad' (416) or null (whole). */
function byteRange(header: string | null, size: number): [number, number] | 'bad' | null {
  const match = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (match[1] === '' && match[2] === '')) return null
  let start: number
  let end: number
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]))
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  }
  return start >= size || start > end ? 'bad' : [start, end]
}

const stream = (file: string, start: number, end: number) =>
  Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>

/** A request to `app://gladoffice/…`, answered from the web build in `root`. */
export async function serveApp(root: string, csp: string, request: Request): Promise<Response> {
  const headers: Record<string, string> = { ...ISOLATION, 'Content-Security-Policy': csp }
  const url = new URL(request.url)
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return notFound(headers)
  }
  if (url.host !== APP_HOST) return notFound(headers)
  let file = await inside(root, path)
  if (!file) return notFound(headers)
  let info = await stat(file).catch(() => null)
  if (info?.isDirectory()) {
    file = join(file, 'index.html')
    info = await stat(file).catch(() => null)
  } else if (!info) {
    // as the web host: a missing file is a 404, a missing route the app page
    const extension = extname(path)
    if (extension && extension !== '.html') return notFound(headers)
    file = join(root, 'index.html')
    info = await stat(file).catch(() => null)
  }
  // a folder's index or the app page may itself be a link out
  if (!info?.isFile() || (await linkedOut(root, file))) return notFound(headers)
  headers['Content-Type'] = contentType(file)
  if (file.endsWith('.html')) {
    const html = await readFile(file, 'utf8')
    headers['Content-Security-Policy'] = withInlineScripts(csp, html)
    return new Response(html, { status: 200, headers })
  }
  return fileResponse(file, info.size, request, headers)
}

/** `file` of `size` bytes with `headers`, whole or the one byte range `request` asks for. */
export function fileResponse(
  file: string,
  size: number,
  request: Request,
  headers: Record<string, string>,
): Response {
  headers['Accept-Ranges'] = 'bytes'
  const range = byteRange(request.headers.get('Range'), size)
  if (range === 'bad') {
    headers['Content-Range'] = `bytes */${size}`
    return new Response(null, { status: 416, headers })
  }
  const [start, end] = range ?? [0, size - 1]
  headers['Content-Length'] = String(end - start + 1)
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  const body = size ? stream(file, start, end) : null
  return new Response(body, { status: range ? 206 : 200, headers })
}

const pageHeaders = new Map<string, Record<string, Record<string, string>>>()

/** `desktop-headers.json`, kept once read; a missing one is read again next time (a rebuild) */
async function headersOf(root: string): Promise<Record<string, Record<string, string>>> {
  const known = pageHeaders.get(root)
  if (known) return known
  try {
    const read = JSON.parse(await readFile(join(root, 'desktop-headers.json'), 'utf8'))
    pageHeaders.set(root, read)
    return read
  } catch {
    return {}
  }
}

/**
 * A request to `gladoffice-content://localhost/…`: only the pages `desktop-headers.json`
 * names, each with its own policy and sandbox (apps/web/config/usercontent.ts), and framed
 * by the app only (the file, shared with the mobile app, names no ancestors).
 */
export async function serveContent(root: string, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const name = url.pathname.replace(/^\//, '')
  const pages = await headersOf(root)
  if (url.host !== CONTENT_HOST || !Object.hasOwn(pages, name) || name.includes('/'))
    return notFound({})
  const headers = { ...pages[name] }
  const policy = headers['Content-Security-Policy']
  if (policy && !policy.includes('frame-ancestors'))
    headers['Content-Security-Policy'] = `${policy}; frame-ancestors app://${APP_HOST}`
  return new Response(await readFile(join(root, name)), { status: 200, headers })
}
