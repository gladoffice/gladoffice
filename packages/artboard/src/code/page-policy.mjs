// SPDX-License-Identifier: Apache-2.0
// Plain JavaScript: Node loads it in the web app's build configuration, which reaches no
// TypeScript source of a package (apps/web/tests/config-imports.test.ts).
// What the content origin's pages are made of, shared by the app's build
// (apps/web/config/usercontent.ts) and the CLI's own code page (packages/cli/src/code-page.ts):
// the code page's policy (docs/spec/code-layer.md, 2) and the script with which every content
// page takes its one message (docs/spec/architecture.md, Outside content).

/** the code page's policy without `script-src`, `frame-ancestors` and `sandbox`: no network */
export const CODE_PAGE_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; " +
  "font-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"

/**
 * the code page's script sources beside its hashes: the worker and the author's script are
 * data: scripts, which name no server and inherit the page's policy. Not blob:: WebKit
 * refuses a blob: worker of an opaque origin under COEP require-corp (code-layer.md, 2).
 */
export const CODE_SCRIPT_SOURCES = 'data:'

/** what the code page's receiver does with the app's message: start the worker (frame.ts) */
export const CODE_PAGE_SHOW = 'function (data, ports) { gladofficeCode.answerParent(data, ports) }'

/**
 * First in a page that runs a file's own script (docs/spec/architecture.md, A file's own
 * script): no CSP directive stops WebRTC, so its constructor goes, and Trusted Types refuse
 * every way to a frame with a script of its own, which would have a fresh one. The file's
 * script may replace any built-in function, so the policy calls only the ones kept here.
 * `__gladLoop`, called in each loop of a drawing's script (apps/svg/src/io/loop-guard.ts), ends
 * what has held the page for five seconds without a pause
 */
export const GUARD = `(function () {
  delete window.RTCPeerConnection
  delete window.webkitRTCPeerConnection
  delete window.XSLTProcessor
  var clock = performance, now = clock.now, later = setTimeout, call = Reflect.apply, calls = 0, since = null, over = false
  window.__gladLoop = function () {
    if (!over) {
      if (++calls & 63) return
      var time = call(now, clock, [])
      if (since === null) { since = time; later(function () { since = null; over = false }, 0) }
      over = time - since > 5000
    }
    if (over) throw new Error('A loop ran for more than 5 seconds')
  }
  if (!window.trustedTypes) return
  var apply = Reflect.apply, lower = String.prototype.toLowerCase, indexOf = String.prototype.indexOf
  trustedTypes.createPolicy('default', {
    createHTML: function (text, type, sink) {
      if (sink !== 'Element innerHTML' && sink !== 'Element outerHTML' && sink !== 'ShadowRoot innerHTML' &&
        sink !== 'Element insertAdjacentHTML' && sink !== 'Range createContextualFragment') return null
      return apply(indexOf, apply(lower, text, []), ['srcdoc']) < 0 ? text : null
    },
    createScript: function (text, type, sink) { return sink === 'Location href' ? null : text }
  })
})()`
/** such a page's policy without `script-src`, `frame-ancestors` and `sandbox` */
export const GUARDED_PAGE_POLICY = `${CODE_PAGE_POLICY}; require-trusted-types-for 'script'; trusted-types default`

/**
 * Shows a file's own script one frame further in: a frame can navigate itself to any address
 * its parent's policy allows, and the app's allows https: for embeds, this page's nothing.
 * `content`: the inner page's HTML after `scripts`, an expression of `data`
 */
export const showGuarded = (scripts, content) =>
  `function (data) {
  if (window.trustedTypes) trustedTypes.createPolicy('default', { createHTML: function (text) { return text } })
  var frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
  frame.srcdoc = '<!doctype html>' + ${JSON.stringify(scripts.map((script) => `<script>${script}</script>`).join(''))} + ${content}
  document.body.append(frame)
}`

/** a library inlined into a page: nothing in it may close the script element */
export const inlineScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1')

/**
 * The scripts of the page that records a drawing's own script (docs/spec/svg-record.md):
 * `recorder` is the bundle of apps/svg/src/record/page.ts as `gladofficeRecord`. It runs in
 * the inner frame, where the drawing waits in a template; its answer goes on to the app.
 */
export const svgRecordScripts = (appOrigins, recorder) =>
  [
    "addEventListener('message', function (event) { var frame = document.querySelector('iframe')\n" +
      "if (frame && event.source === frame.contentWindow) parent.postMessage(event.data, '*') })",
    contentReceiver(
      appOrigins,
      showGuarded(
        [
          GUARD,
          `${inlineScript(recorder)}\naddEventListener('load', gladofficeRecord.answerParent, { once: true })`,
        ],
        "'<body><template>' + String(data.svg).replace(/srcdoc(?=\\s*=)/gi, '_srcdoc') + '</template>'",
      ),
    ),
  ].map(inlineScript)

/**
 * A content page's receiver: it takes one message from the page that framed it, only from
 * `appOrigins` (or a local app on its scheme and host ten ports down; null: whatever page
 * framed it, as an exported page frames its code, code-layer.md 7), and calls `show` (a
 * function's source) with its data and the ports sent with it.
 */
export const contentReceiver = (appOrigins, show) =>
  `;(function () {
  var APP = ${JSON.stringify(appOrigins)}
  function fromApp(origin) {
    if (APP === null || APP.indexOf(origin) >= 0) return true
    var local = location.protocol + '//' + location.hostname + ':' + (location.port - 10)
    return !!location.port && origin === local
  }
  if (parent === self) return
  var show = ${show}
  addEventListener('message', function receive(event) {
    var data = event.data
    if (event.source !== parent || !fromApp(event.origin)) return
    if (!data || data.type !== 'gladoffice-content') return
    removeEventListener('message', receive)
    // before show: its document.open stops a reload the parent began, which waits for this
    parent.postMessage({ type: 'gladoffice-content-shown' }, '*')
    show(data, event.ports)
  })
  parent.postMessage({ type: 'gladoffice-content-ready' }, '*')
})()`
