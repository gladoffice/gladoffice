// SPDX-License-Identifier: Apache-2.0
// View › Record script as animation, and the app's own page for a recording: a hidden frame on
// the content origin (docs/spec/svg-record.md).
import { CONTENT_SANDBOX, contentUrl, sendWhenReady } from '@gladoffice/ui/content-frame'
import { msg } from '../i18n'
import '../i18n/en-late'
import type { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'
import { ReplaceProjectCommand } from '../utils/file-operations'
import { RECORD_WAIT, RECORDED } from './protocol'
import { recordScript, type ScriptRunner } from './record'

export const frameRunner =
  (signal?: AbortSignal): ScriptRunner =>
  (svg) => {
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
    const made = await recordScript(project, frameRunner(), () => editor.document.project)
    if (made.project) editor.document.execute(ReplaceProjectCommand(made.project, 'Record script'))
    if (made.moves) enterMode(editor, 'animate')
    editor.showToasts(made.messages)
  } catch {
    editor.showToast(msg('record.failed'), 'error')
  }
}
