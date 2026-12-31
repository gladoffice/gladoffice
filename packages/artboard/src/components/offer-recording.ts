// SPDX-License-Identifier: Apache-2.0
import { t } from '../i18n'
import type { EditorConfig } from './config'
import { choiceDialog, errorToast } from './overlays.svelte'

/** A recording the design cannot take, offered as a file until it is saved or deleted. */
export async function offerRecording(
  save: EditorConfig['saveExport'],
  recording: Blob,
  name: string,
): Promise<void> {
  const saved = () =>
    save(recording, name).catch((err: unknown) => {
      const error = err instanceof Error ? err.message : String(err)
      errorToast(t('Export failed: {error}', { error }), err)
      return false
    })
  while (!(await saved())) {
    const pick = await choiceDialog<'delete' | 'save' | 'once'>({
      title: t('Recording'),
      message: name,
      choices: [
        { id: 'delete', label: t('Delete'), danger: true },
        { id: 'save', label: t('Save'), primary: true },
      ],
      unasked: 'once',
    })
    // a save that fails without asking would go round for ever when the question cannot be asked
    if (pick === 'once') return void (await saved())
    if (pick !== 'save') return
  }
}
