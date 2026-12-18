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
