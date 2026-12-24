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
    const pick = await choiceDialog({
      title: t('Recording'),
      message: name,
      choices: [
        { id: 'delete', label: t('Delete'), danger: true },
        { id: 'save', label: t('Save'), primary: true },
      ],
    })
    if (pick !== 'save') return
  }
}
