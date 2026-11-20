#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The .px editor (README.md in this folder, "The editor"): a page that edits a `.px` both
// ways (draw on the canvas and the text changes; change the text and the drawing follows),
// with 1×/4×/moss-4 previews, onion skin, the ground line, locked tile edges, clip playback
// and a live `.pxmap`.
//   node tools/svg-assets/pixel/editor.mjs --standalone <editor.html>
//     writes one self-contained page: open it from disk in Firefox or WebKit (Open… and
//     Save work through the browser's file picker and downloads).
//   node tools/svg-assets/pixel/editor.mjs <folder> [--port 4190] [--palettes dir]
//     serves the page on http://127.0.0.1:<port>/ with the `.px` and `.pxmap` files of the
//     folder; Save writes the `.px` and, when it has no errors, its SVG beside it.
// Node 20 or later, no dependencies, no network beyond the local port.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { collectPx, compilePx, loadPalettes } from './px.mjs'
import { takeFlag } from './build.mjs'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const read = (name) => readFileSync(join(HERE, name), 'utf8')

/** px-core.mjs and px-edit.mjs as one classic script that defines `PX`. */
export function inlineFormat() {
  const names = new Set()
  const body = ['px-core.mjs', 'px-edit.mjs']
    .map((file) =>
      read(file)
        .replace(/^import [^\n]*\n/gm, '')
        .replace(/^export (function|const) (\w+)/gm, (_, kind, name) => {
          names.add(name)
          return `${kind} ${name}`
        }),
    )
    .join('\n')
  return `const PX = (() => {\n${body}\nreturn { ${[...names].join(', ')} }\n})()`
}

/** The editor page with the format code, the palettes and the editor script filled in. */
export function editorHtml(palettes = loadPalettes()) {
  const json = JSON.stringify(palettes).replace(/</g, '\\u003c')
  const px = `${inlineFormat()}\nconst PALETTES = ${json}`
  return read('editor.html')
    .replace('/*__PX__*/', () => px)
    .replace('/*__EDITOR__*/', () => read('editor.js'))
}

/** The path of `rel` inside `root`, or null when it leaves the folder or is not a .px/.pxmap. */
export function safePath(root, rel) {
  if (!rel || !/\.(px|pxmap)$/.test(rel)) return null
  const full = resolve(root, rel)
  return full.startsWith(resolve(root) + sep) ? full : null
}

/** The editor's server for one folder. */
export function editorServer(root, palettes = loadPalettes()) {
  const page = editorHtml(palettes)
  const list = () =>
    [...collectPx([root]), ...collectMaps(root)]
      .map((f) => relative(root, f).split(sep).join('/'))
      .sort()
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
      res.end(body)
    }
    try {
      if (url.pathname === '/' && req.method === 'GET')
        return send(200, page, 'text/html; charset=utf-8')
      if (url.pathname === '/api/list')
        return send(200, JSON.stringify({ files: list() }), 'application/json')
      if (url.pathname !== '/api/file') return send(404, 'not found')
      const full = safePath(root, url.searchParams.get('path'))
      if (!full) return send(400, 'only .px and .pxmap files inside the folder')
      if (req.method === 'GET') return send(200, readFileSync(full, 'utf8'))
      if (req.method !== 'PUT') return send(405, 'GET or PUT')
      const chunks = []
      for await (const c of req) chunks.push(c)
      const text = Buffer.concat(chunks).toString('utf8')
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, text)
      let message = `saved ${basename(full)}`
      if (full.endsWith('.px')) {
        const r = compilePx(text, palettes, { expectId: basename(full, '.px') })
        if (r.svg) {
          writeFileSync(full.replace(/\.px$/, '.svg'), r.svg)
          message += ` and ${r.asset.id}.svg`
        } else message += `; SVG not written (${r.errors.length} errors)`
      }
      return send(200, JSON.stringify({ message }), 'application/json')
    } catch (e) {
      return send(500, JSON.stringify({ message: e.message }), 'application/json')
    }
  })
}

/** Every `.pxmap` under a folder (hidden folders and node_modules left out), sorted. */
function collectMaps(dir) {
  const out = []
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.') || name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...collectMaps(path))
    else if (name.endsWith('.pxmap')) out.push(path)
  }
  return out
}

function main(argv) {
  const args = [...argv]
  const standalone = takeFlag(args, '--standalone')
  const port = Number(takeFlag(args, '--port') ?? 4190)
  const paletteDir = takeFlag(args, '--palettes')
  const palettes = loadPalettes(paletteDir)
  if (standalone) {
    writeFileSync(standalone, editorHtml(palettes))
    console.log(`wrote ${standalone}: open it in Firefox or WebKit`)
    return
  }
  if (args.length !== 1) {
    console.error(
      'usage: editor.mjs <folder> [--port 4190] [--palettes dir] | editor.mjs --standalone <editor.html>',
    )
    process.exitCode = 2
    return
  }
  const root = resolve(args[0])
  editorServer(root, palettes).listen(port, '127.0.0.1', function () {
    console.log(`pixel editor for ${root}: http://127.0.0.1:${this.address().port}/ (Ctrl+C stops)`)
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
