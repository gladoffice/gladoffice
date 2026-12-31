// SPDX-License-Identifier: Apache-2.0
// A package saved as one file in a git folder becomes its folder (docs/spec/git-folder.md, From a
// file to its folder), so git shows and merges what changed inside it.
import { type GitFolderHost, type OfficeFile, platform } from '@gladoffice/platform'
import { unpackPackage } from '@gladoffice/platform/package-folder'
import { GLADAUDIO_MIMETYPE, storedMimetype } from '@gladoffice/platform/zip-head'
import { t } from '../i18n/runtime.svelte'
import '../i18n/en-late'
import { notify } from '../lib/notices.svelte'
import type { Tab } from '../lib/workspace/state.svelte'
import { folderMessage } from './messages'

/** The files cross to the native side in one piece, beside the file itself. */
const MOST = 256 * 1024 * 1024

/** The documents whose disk cannot do it: not tried again at each save. */
const cannot = new Set<string>()

/** After the file's own version is made: the folder is the next one. */
export async function keepAsFolder(
  git: GitFolderHost,
  tab: Tab,
  path: string,
  saved: OfficeFile,
): Promise<void> {
  const { files } = platform
  const extension = saved.name.split('.').pop()!.toLowerCase()
  if (
    saved.form ||
    cannot.has(path) ||
    !files.toFolder ||
    files.path?.(saved.id) !== path ||
    !tab.saveFormats?.some((type) => type.folder && type.extensions.includes(extension)) ||
    // its sounds are too large to copy at a save, and git keeps them whole in either form
    storedMimetype(saved.bytes) === GLADAUDIO_MIMETYPE ||
    saved.bytes.byteLength > MOST
  )
    return
  const entries = unpackPackage(saved.bytes)
  try {
    if (!(await files.toFolder(saved.id, path, new Map([['', saved.bytes], ...entries])))) {
      cannot.add(path)
      return
    }
  } catch (error) {
    // the document is still its file, already kept; the next save tries again
    console.warn('GladOffice: the document stays one file', error)
    return
  }
  if (tab.file?.id === saved.id) tab.file = { ...tab.file, form: 'folder' }
  notify(() => t('gitFolderNowFolder', { name: saved.name }))
  await git.commit(path, folderMessage(saved.name), entries)
}
