// SPDX-License-Identifier: Apache-2.0
// Generate a picture… of the controls (docs/spec/generated-pictures.md): the dialog, then the
// picture as an uploaded one. Loaded on first use.
import { askPicture } from '@gladoffice/ai-web/picture-dialog'
import { importImageFile } from '../export/images'
import { t } from '../i18n'
import { locale } from '../i18n/locale.svelte'
import { generatedElement, takeGenerated } from '../media/generate-picture'
import { shownPicture } from '../media/shown-picture'
import { editor, findElement } from '../store/editorStore.svelte'
import { insertElements, pictureWidth, startedHere } from './actions'
import { errorToast } from './overlays.svelte'

/** Asks for a description, then puts the picture into the image element `id`, else a new one. */
export async function generatePicture(id?: string): Promise<void> {
  const from = startedHere()
  const frame = id ? findElement(editor.page, id) : undefined
  const made = await askPicture({
    lang: locale.current,
    ...(frame ? { aspect: frame.width / frame.height } : {}),
    ...(frame?.type === 'image' && frame.src ? { image: () => shownPicture(frame) } : {}),
  })
  if (!made) return
  try {
    const picture = { ...made, ...(await importImageFile(made.blob)) }
    const page = editor.doc.pages[editor.landing(from.page)]!
    // the frame can go while the provider draws (another AI's edit, a file reload)
    if (id && findElement(page, id)?.type === 'image')
      editor.apart(() =>
        editor.updateElements([id], (el) => {
          if (el.type === 'image') takeGenerated(el, picture)
        }),
      )
    else insertElements([generatedElement(picture, pictureWidth())], { from })
  } catch (error) {
    errorToast(t('Could not import {name}', { name: t('Generate a picture') }), error)
  }
}
