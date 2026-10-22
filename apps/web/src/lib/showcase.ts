// SPDX-License-Identifier: Apache-2.0
// The motion showcase (docs/spec/motion.md, 9.15): its address opens the showcase
// documents, made from this build's effect registry, as new tabs. Nothing links to it.
import { messageForError } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { openFile } from './workspace.svelte'

/** open every showcase document, or the one named `key`; the first opened is in front */
export async function openMotionShowcase(key?: string): Promise<void> {
  try {
    const { motionShowcase, showcaseFile } = await import('@gladoffice/artboard/motion-showcase')
    const docs = motionShowcase().filter((d) => !key || d.key === key)
    for (const [i, { doc }] of docs.entries()) {
      const file = showcaseFile(doc)
      await openFile(
        {
          id: file.id,
          name: file.name,
          bytes: new TextEncoder().encode(file.text),
          mimeType: 'application/vnd.gladoffice+json',
          lastModified: doc.updatedAt,
        },
        { background: i > 0 },
      )
    }
  } catch (error) {
    notify(() => t('openFailed', { error: messageForError(error) }), true)
  }
}
