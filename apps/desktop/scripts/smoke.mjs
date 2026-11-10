// SPDX-License-Identifier: Apache-2.0
// Launch smoke test of a built desktop app (docs/spec/desktop.md, Acceptance): starts the
// app through tauri-driver and WebKitWebDriver (Linux), checks that the page has
// shared memory (the converter's threads), opens a new document in each editor, then relaunches the app
// with files on its command line, as the system does when a file is opened from the file
// manager: a .docx opens in Docs, and a .doc opens through the bundled office converter;
// a second launch with a file hands it to the running window (one instance); the window
// has no native title bar and the tab row's own buttons maximize, restore and minimize it.
//
//   node scripts/smoke.mjs <app binary> [--port 4350]
//
// Needs `tauri-driver` and `WebKitWebDriver` on PATH and a display (DISPLAY, e.g. Xvfb) with
// a window manager (e.g. openbox) for the minimize check; set GDK_BACKEND=x11, or GTK opens
// the window on the desktop's own Wayland session.
// Prints one line per check and exits nonzero on the first failure.
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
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
  const screenshot = () => call('GET', `/session/${id}/screenshot`)
  return { id, run, screenshot, close: () => call('DELETE', `/session/${id}`) }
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
  const host = document.querySelector('.editor-panel:not([hidden]) [data-editor-kind="' + kind + '"]')
  if (!host) return { ok: false, why: 'no editor', tabs: document.querySelectorAll('.tab').length }
  if (document.querySelector('.editor-panel:not([hidden]) .editor-loading')) return { ok: false, why: 'loading' }
  const root = host.tagName === 'IFRAME' ? host.contentDocument : host
  if (!root || !root.querySelector('.gladoffice-file-menu-trigger')) return { ok: false, why: 'no file menu' }
  // a converted file shows Opening… on its tab until LibreOffice is done
  const tab = document.querySelector('.tab[aria-selected="true"]')?.getAttribute('title') ?? ''
  if (tab.includes('Opening')) return { ok: false, why: 'opening', tab }
  // the page's text, through nested same-origin frames and shadow roots
  const texts = []
  const walk = (node) => {
    if (!node) return
    if (node.body) texts.push(node.body.innerText ?? '')
    else if (node.innerText !== undefined) texts.push(node.innerText)
    for (const element of (node.body ?? node).querySelectorAll('*')) {
      if (element.shadowRoot) walk(element.shadowRoot)
      if (element.tagName === 'IFRAME') {
        try { walk(element.contentDocument) } catch {}
      }
    }
  }
  walk(root)
  const text = texts.join(' ')
  const error = document.querySelector('[role="alert"]')
  return { ok: true, title: tab, alert: error?.textContent?.trim() ?? '', text: text.slice(0, 4000) }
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
  const memory = await run(
    'return { isolated: self.crossOriginIsolated === true, sab: typeof SharedArrayBuffer, app: location.origin }',
  )
  // Linux's webview is never isolated; the app turns shared memory on instead
  if (memory.sab !== 'function')
    throw new Error(`the page has no SharedArrayBuffer: ${JSON.stringify(memory)}`)
  pass('the page has shared memory for the converter', `${memory.app}, isolated ${memory.isolated}`)

  // About offers Updates and storage, whose numbers come from the app's own commands
  // (docs/spec/desktop.md, Updates and storage)
  await run(`document.querySelector('#about-button').click()`)
  await until(
    run,
    `return !!document.querySelector('#about-app-updates') && !document.querySelector('#about-install')`,
    'About offers Updates and storage',
  )
  await run(`document.querySelector('#about-app-updates').click()`)
  const updates = await until(
    run,
    `const version = document.querySelector('#app-updates-version')?.textContent
    const used = document.querySelector('.install-storage-used')?.textContent
    const mode = document.querySelector('#app-updates-mode input:checked')?.value
    return version && used && mode ? { ok: true, version: version.trim(), used, mode } : { ok: false, version, used, mode }`,
    'Updates and storage shows the version, storage and setting',
  )
  // the webview's HTTP cache is cleared by the app and the freed size reported
  await run(`document.querySelector('#install-clear-offline').click()`)
  await until(
    run,
    `return !!document.querySelector('#install-cleared')`,
    'clearing the cache reports what it freed',
    20_000,
  )
  await run(`document.querySelector('#app-updates-dialog').close()`)
  pass(
    "About opens Updates and storage with the app's version, storage and update setting",
    `${updates.version}, ${updates.used}, ${updates.mode}`,
  )
  for (const kind of KINDS) {
    const type = kind === 'code' ? 'text' : kind
    await run(`location.hash = '#/new/${type}'`)
    const ready = await until((script) => run(script, [kind]), EDITOR_READY, `${kind} opens`)
    pass(`a new ${kind} document opens`, ready.title)
    await run(`location.hash = '#/'`)
    await sleep(500)
  }

  // a second launch hands its file to the running window and exits (one instance)
  const second = spawn(app, [repo + 'e2e/assets/justify-pagegap-fr.docx'], { stdio: 'ignore' })
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 30_000)
    second.on('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
  if (exited === null) {
    second.kill()
    throw new Error('a second launch did not exit')
  }
  const handed = await until(
    (script) => run(script, ['docs']),
    EDITOR_READY.replace(
      'return { ok: true',
      "if (!tab.includes('justify-pagegap-fr')) return { ok: false, why: 'not handed over', tab }\n  return { ok: true",
    ),
    'the running window opens the second launch file',
  )
  pass('a second launch opens its file in the running window and exits', handed.title)

  // the tab row is the title bar (docs/spec/desktop.md, Window frame); maximising needs a
  // window manager on the display (the launch script starts one)
  const frame = await run(`return Promise.all([
    window.__TAURI_INTERNALS__.invoke('plugin:window|is_decorated'),
    document.querySelector('.shell-bar')?.getAttribute('data-tauri-drag-region'),
    [...document.querySelectorAll('.window-control')].map((button) => button.getAttribute('aria-label')),
  ])`)
  if (frame[0] !== false || frame[1] !== 'deep' || frame[2].join() !== 'Minimize,Maximize,Close')
    throw new Error(`the window frame: ${JSON.stringify(frame)}`)
  const windowState = (expected, label) => `
    return window.__TAURI_INTERNALS__.invoke('plugin:window|is_maximized').then((maximized) => {
      const shown = document.querySelectorAll('.window-control')[1].getAttribute('aria-label')
      return maximized === ${expected} && shown === '${label}' ? true : { ok: false, maximized, shown }
    })`
  await run(`document.querySelectorAll('.window-control')[1].click()`)
  await until(run, windowState(true, 'Restore Down'), 'the Maximize button maximizes', 15_000)
  await run(`document.querySelectorAll('.window-control')[1].click()`)
  await until(run, windowState(false, 'Maximize'), 'the Restore button restores', 15_000)
  await run(`document.querySelectorAll('.window-control')[0].click()`)
  await until(
    run,
    `return window.__TAURI_INTERNALS__.invoke('plugin:window|is_minimized')`,
    'the Minimize button minimizes',
    15_000,
  )
  pass(
    "the window has no native title bar and the tab row's buttons maximize, restore and minimize it",
  )
  await current.close()
  current = undefined

  // files the system hands over at launch
  for (const [file, kind, expected] of [
    ['e2e/assets/justify-pagegap-fr.docx', 'docs', ''],
    ['packages/file-parse/tests/fixtures/legacy-sample.doc', 'docs', 'Legacy DOC body text'],
  ]) {
    current = await session([repo + file])
    const ready = await until(
      (script) => current.run(script, [kind]),
      EDITOR_READY,
      `${file} opens in ${kind}`,
      240_000,
    )
    if (ready.alert) throw new Error(`${file}: ${ready.alert}`)
    if (!ready.text.includes(expected))
      throw new Error(`${file}: "${expected}" is not on the page: ${ready.text.slice(0, 300)}`)
    pass(`${file.split('/').pop()} from the command line opens in ${kind}`, ready.title)
    await current.close()
    current = undefined
  }
  console.log(`${checks.length} checks passed`)
} catch (error) {
  console.error(`FAIL ${error.message}`)
  process.exitCode = 1
  // SMOKE_SCREENSHOT=<file.png> keeps what the window showed
  if (current && process.env.SMOKE_SCREENSHOT) {
    const png = await current.screenshot().catch(() => null)
    if (png) writeFileSync(process.env.SMOKE_SCREENSHOT, Buffer.from(png, 'base64'))
  }
} finally {
  if (current) await current.close().catch(() => {})
  driver.kill()
}
