// SPDX-License-Identifier: Apache-2.0
// The drawing's own script in a frame on the content origin: View › Run script preview, and View ›
// Record script as animation in a hidden one (docs/spec/svg-record.md).
import { CONTENT_SANDBOX, contentUrl, sendWhenReady } from '@gladoffice/ui/content-frame'
import { msg } from '../i18n'
import '../i18n/en-late'
import { guardLoops } from '../io/loop-guard'
import { scriptPreviewHtml } from '../io/svg-script'
import type { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'
import { previewContent, ReplaceProjectCommand } from '../utils/file-operations'
import { RECORD_WAIT, RECORDED } from './protocol'
import { recordScript, type ScriptRunner } from './record'

export const previewScript = async (editor: Editor): Promise<void> =>
  previewContent(editor, 'svg-run', editor.t('menu.view.runScriptPreview'), {
    html: await guardLoops(scriptPreviewHtml(editor.document.project)),
  })

export const frameRunner =
  (editor: Editor, signal?: AbortSignal): ScriptRunner =>
  async (drawing) => {
    const svg = await guardLoops(drawing)
    if ((await editor.host.keepWork?.()) === false)
      throw new Error('the unsaved work could not be kept first')
    signal?.throwIfAborted()
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', CONTENT_SANDBOX['svg-record'])
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;border:0;visibility:hidden;pointer-events:none;z-index:-1'
    const done = new AbortController()
    const unready = sendWhenReady(frame, { svg })
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error('the script did not finish'))
      const timer = setTimeout(fail, RECORD_WAIT)
      done.signal.addEventListener('abort', () => clearTimeout(timer))
      signal?.addEventListener('abort', fail, { signal: done.signal })
      addEventListener(
        'message',
        ({ source, origin, data }: MessageEvent) => {
          if (source === frame.contentWindow && origin === 'null' && data?.type === RECORDED)
            resolve(data.recording)
        },
        { signal: done.signal },
      )
      frame.src = contentUrl('svg-record')
      document.body.append(frame)
    }).finally(() => {
      done.abort()
      unready()
      frame.remove()
    })
  }

/** Runs the drawing's scripts and keeps their motion, as one undo step. */
export async function recordOwnScript(editor: Editor): Promise<void> {
  editor.showToast(msg('record.running'))
  try {
    const { project } = editor.document
    const made = await recordScript(project, frameRunner(editor), () => editor.document.project)
    if (made.project) editor.document.execute(ReplaceProjectCommand(made.project, 'Record script'))
    if (made.moves) enterMode(editor, 'animate')
    editor.showToasts(made.messages)
  } catch {
    editor.showToast(msg('record.failed'), 'error')
  }
}
