// SPDX-License-Identifier: Apache-2.0
// Settings › Ask for a note when saving (docs/spec/git-folder.md, Save with note): off by
// default, stored only when on; read at each save.
import { readLocalPref } from '@gladoffice/platform/local-pref'

export const ASK_NOTE_KEY = 'gladoffice.gitFolder.askNote'

export const askNoteOnSave = (): boolean => readLocalPref(ASK_NOTE_KEY) === 'on'
