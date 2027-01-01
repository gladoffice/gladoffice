// SPDX-License-Identifier: Apache-2.0
// svg apply's recordScript (docs/spec/svg-record.md): the app's content page `svg-record`,
// framed by an empty page of the local Chrome, Chromium or Edge, whose network goes nowhere.
import type { ScriptRunner } from '@gladoffice/svg/agent-ops'
import { RECORD_WAIT, RECORDED } from '@gladoffice/svg/record/protocol'
import { svgRecordPage } from '../code-page'
import type { CommandContext } from '../registry'
import { BROWSER_INSTALL_HINT } from '../result'
import { DiagramBrowser, findBrowser } from './diagrams'

/** frames the page, sends it the drawing once it is ready and resolves with its answer */
const HOST = `globalThis.gladofficeRecordSvg = (svg) => new Promise((resolve) => {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
  addEventListener('message', ({ source, data }) => {
    if (source !== frame.contentWindow) return
    if (data?.type === 'gladoffice-content-ready')
      source.postMessage({ type: 'gladoffice-content', svg }, '*')
    if (data?.type === ${JSON.stringify(RECORDED)}) resolve(data.recording ?? null)
  })
  frame.src = 'https://usercontent.' + location.host + '/svg-record.html'
  document.body.append(frame)
})`

export const svgScriptRunner =
  (ctx: CommandContext): ScriptRunner =>
  async (svg) => {
    const executable = findBrowser(ctx.env)
    if (!executable) throw new Error(`it runs in a browser: ${BROWSER_INSTALL_HINT}`)
    const browser = await DiagramBrowser.launch(executable, async () => HOST, {
      secure: true,
      content: svgRecordPage,
    })
    try {
      const run = browser.evaluate(`gladofficeRecordSvg(${JSON.stringify(svg)})`)
      return await browser.limit(run, RECORD_WAIT)
    } finally {
      await browser.close()
    }
  }
