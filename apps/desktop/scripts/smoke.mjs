// SPDX-License-Identifier: Apache-2.0
// Launch smoke test of a built desktop app (docs/spec/desktop.md, Acceptance): starts the
// app through tauri-driver and WebKitWebDriver (Linux), checks that the page is
// cross-origin isolated, opens a new document in each editor, then relaunches the app
// with files on its command line, as the system does when a file is opened from the file
// manager: a .docx opens in Docs, and a .doc opens through the bundled office converter.
//
//   node scripts/smoke.mjs <app binary> [--port 4350]
//
// Needs `tauri-driver` and `WebKitWebDriver` on PATH and a display (DISPLAY, e.g. Xvfb).
// Prints one line per check and exits nonzero on the first failure.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const KINDS = ['docs', 'sheets', 'slides', 'pdf', 'design', 'code', 'music']
const repo = fileURLToPath(new URL('../../../', import.meta.url))

const args = process.argv.slice(2)
const app = args.find((arg) => !arg.startsWith('--'))
const port = Number(args[args.indexOf('--port') + 1] || 4350)
if (!app) {
  console.error('Usage: node scripts/smoke.mjs <app binary> [--port 4350]')
  process.exit(2)
}
const base = `http://127.0.0.1:${port}`

async function call(method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await response.json()
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json.value ?? json)}`)
  return json.value
}

async function session(appArgs) {
  const value = await call('POST', '/session', {
    capabilities: { alwaysMatch: { 'tauri:options': { application: app, args: appArgs } } },
  })
  const id = value.sessionId
  const run = (script, scriptArgs = []) =>
    call('POST', `/session/${id}/execute/sync`, { script, args: scriptArgs })
  return { id, run, close: () => call('DELETE', `/session/${id}`) }
}

/** Polls `script` until it returns a truthy value, which it returns. */
async function until(run, script, label, timeout = 90_000) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    last = await run(script).catch((error) => String(error))
    if (last && last !== true && typeof last === 'object' && last.ok) return last
    if (last === true) return last
    await sleep(500)
  }
  throw new Error(`${label}: timed out (${JSON.stringify(last)})`)
}

// the active editor of `kind` has finished loading and shows its File menu
const EDITOR_READY = `
  const kind = arguments[0]
  const host = [...document.querySelectorAll('[data-editor-kind="' + kind + '"]')].pop()
  if (!host) return { ok: false, why: 'no editor', tabs: document.querySelectorAll('.tab').length }
  if (document.querySelector('.editor-panel:not([hidden]) .editor-loading')) return { ok: false, why: 'loading' }
  const root = host.tagName === 'IFRAME' ? host.contentDocument : host
  if (!root || !root.querySelector('.gladoffice-file-menu-trigger')) return { ok: false, why: 'no file menu' }
  const error = document.querySelector('[role="alert"]')
  return { ok: true, title: document.querySelector('.tab[aria-selected="true"]')?.getAttribute('title') ?? '', alert: error?.textContent?.trim() ?? '' }
`

const checks = []
function pass(label, detail = '') {
  checks.push(label)
  console.log(`ok   ${label}${detail ? ` (${detail})` : ''}`)
}

const driver = spawn('tauri-driver', ['--port', String(port), '--native-port', String(port + 1)], {
  stdio: ['ignore', 'inherit', 'inherit'],
})
let current
try {
  // fetch() rejects while the port is still closed
  let up = false
  for (let i = 0; i < 30 && !up; i++) {
    up = await fetch(`${base}/status`).then(
      (response) => response.ok,
      () => false,
    )
    if (!up) await sleep(500)
  }
  if (!up) throw new Error('tauri-driver did not start')

  current = await session([])
  const { run } = current
  await until(
    run,
    `return document.readyState === 'complete' && !!document.querySelector('main, #app, body > *')`,
    'home loads',
  )
  const isolated = await run(
    'return { isolated: self.crossOriginIsolated === true, sab: typeof SharedArrayBuffer, app: location.origin }',
  )
  if (!isolated.isolated)
    throw new Error(`the page is not cross-origin isolated: ${JSON.stringify(isolated)}`)
  pass('the page is cross-origin isolated', `${isolated.app}, SharedArrayBuffer ${isolated.sab}`)
  for (const kind of KINDS) {
    const type = kind === 'code' ? 'text' : kind
    await run(`location.hash = '#/new/${type}'`)
    const ready = await until((script) => run(script, [kind]), EDITOR_READY, `${kind} opens`)
    pass(`a new ${kind} document opens`, ready.title)
    await run(`location.hash = '#/'`)
    await sleep(500)
  }
  await current.close()
  current = undefined

  // files the system hands over at launch
  for (const [file, kind] of [
    ['e2e/assets/justify-pagegap-fr.docx', 'docs'],
    ['packages/file-parse/tests/fixtures/legacy-sample.doc', 'docs'],
  ]) {
    current = await session([repo + file])
    const ready = await until(
      (script) => current.run(script, [kind]),
      EDITOR_READY,
      `${file} opens in ${kind}`,
      240_000,
    )
    if (ready.alert) throw new Error(`${file}: ${ready.alert}`)
    pass(`${file.split('/').pop()} from the command line opens in ${kind}`, ready.title)
    await current.close()
    current = undefined
  }
  console.log(`${checks.length} checks passed`)
} catch (error) {
  console.error(`FAIL ${error.message}`)
  process.exitCode = 1
} finally {
  if (current) await current.close().catch(() => {})
  driver.kill()
}
