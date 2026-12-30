// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tabs, the shell's part (docs/spec/shell.md, Linked tabs): a tab opened on a part
 * of another tab's document (a picture, a page's music, a sound clip, a 3D model) whose Save
 * writes it back there.
 * Loaded when an editor first opens one; the links live in memory only.
 */
import { isPlatformCancellation, type EditorCapture } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { editorKinds, linkedKindFor } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import type { EditorToShell } from '../protocol'
import { askConfirm } from './dialogs.svelte'
import { messageForSaveError } from './error-message'
import { notify } from './notices.svelte'
import { outgrownFor } from './workspace/tab-format'
import {
  autosave,
  captureRev,
  createTab,
  findTab,
  saveEnded,
  saveTab,
  serialize,
  took,
  workspace,
  type Tab,
} from './workspace.svelte'

type Outcome = Extract<EditorToShell, { type: 'linked-saved' }>
const pending = new Map<string, { hostId: string; resolve(answer: Outcome): void }>()

/** the host's notices for what a linked tab of this kind edits: a picture, music, a sound
 * clip, a 3D model */
const NOTICES = {
  image: { updated: 'linkedPictureUpdated', gone: 'linkedPictureGone' },
  music: { updated: 'linkedMusicUpdated', gone: 'linkedMusicGone' },
  audio: { updated: 'linkedAudioUpdated', gone: 'linkedAudioGone' },
  scene3d: { updated: 'linkedModelUpdated', gone: 'linkedModelGone' },
} as const
const noticesOf = (tab: Tab) =>
  tab.kind === 'music' || tab.kind === 'audio' || tab.kind === 'scene3d'
    ? NOTICES[tab.kind]
    : NOTICES.image

/** what the host's document is called now */
const documentName = (hostId: string) => findTab(hostId)?.title ?? ''

/** An editor's message about its links. */
export function receive(
  host: Tab,
  data: Extract<EditorToShell, { type: 'open-linked' | 'linked-saved' }>,
): void {
  if (data.type === 'linked-saved') {
    const entry = pending.get(data.requestId)
    if (entry?.hostId !== host.id) return
    pending.delete(data.requestId)
    entry.resolve(data)
    return
  }
  const kind = linkedKindFor(data.file)
  if (!kind || !editorKinds.includes(kind) || host.closed) return
  const tab = createTab(kind, data.file)
  tab.link = { hostId: host.id, linkId: data.linkId, label: data.label }
  tab.title = t('linkedTitle', { document: host.title, name: data.label })
  // its file is the host's part, not one on disk: nothing to find again or open twice
  tab.openedAs = undefined
  tab.fromFile = false
  if (data.unsaved) tab.dirty = true
}

/** What it was linked to is gone: it goes on as an unsaved document, whose Save asks where. */
function standAlone(tab: Tab): void {
  tab.link = undefined
  tab.dirty = true
  tab.seedFromFile()
  tab.send({ type: 'detached' })
}

/** Save in a linked tab: the host writes the tab's content into its document. */
export async function saveLinked(tab: Tab): Promise<boolean> {
  const link = tab.link
  const host = link && findTab(link.hostId)
  if (!link || !host) return saveTab(tab)
  if (host.openElsewhere) {
    notify(() => t('openElsewhereSaveBlocked', { name: host.title }), { input: true })
    return false
  }
  // several tracks: the host gets their mix, which is not all of the tab (audio.md, Linked tabs)
  const partial = !!outgrownFor(tab)
  tab.phase = 'writing'
  try {
    await tab.recovery.pause()
    // the tab's busy ring paints before the editor starts its capture
    await nextPaint()
    const {
      notices: _notices,
      saveAsFormat: _format,
      ...file
    } = (await serialize(tab)) as EditorCapture
    const requestId = crypto.randomUUID()
    const answer = await new Promise<Outcome>((resolve) => {
      // a host that closed while the tab encoded answers nothing: gone at once
      if (host.closed) return resolve({ type: 'linked-saved', requestId, outcome: 'gone' })
      pending.set(requestId, { hostId: host.id, resolve })
      host.send({ type: 'linked-save', requestId, linkId: link.linkId, file })
    })
    const notices = noticesOf(tab)
    if (answer.outcome === 'gone') {
      notify(() => t(notices.gone, { document: host.title }), true, {
        label: () => t('saveAs'),
        run: () => {
          if (tab.link) standAlone(tab)
          void saveTab(tab, true)
        },
      })
      return false
    }
    if (answer.outcome === 'failed') throw new Error(answer.message || t('editorNotReady'))
    if (!partial)
      took(tab, file, file, {
        rev: Math.max(tab.savedRev, captureRev(file) ?? tab.editRev),
        method: undefined,
        moved: false,
        title: tab.title,
      })
    // the tab's copy is the document's now, which removes it once its own holds the edit
    if (tab.copy && tab.copy.rev <= tab.savedRev) {
      host.handed.push({ file: tab.copy.file, rev: host.editRev })
      tab.copy = undefined
    }
    void autosave(host)
    notify(() => t(notices.updated), false, {
      label: () => t('linkedUndo'),
      run: () => findTab(host.id)?.send({ type: 'linked-undo' }),
    })
    return true
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('saveFailed', { name: tab.title, error: messageForSaveError(error) }), error)
    return false
  } finally {
    saveEnded(tab)
  }
}

/** The host closed: its linked tabs become ordinary unsaved tabs and say so once. */
export function hostClosed(host: Tab): void {
  for (const [id, entry] of pending)
    if (entry.hostId === host.id) {
      pending.delete(id)
      entry.resolve({ type: 'linked-saved', requestId: id, outcome: 'gone' })
    }
  const linked = workspace.tabs.filter((tab) => tab.link?.hostId === host.id)
  linked.forEach(standAlone)
  const name = host.title
  if (linked.length) notify(() => t('linkedHostClosed', { document: name }))
}

/** Close a host whose linked tabs have unsaved changes? Names the tabs. */
export function confirmCloseHost(host: Tab, linked: Tab[]): Promise<boolean> {
  return askConfirm({
    title: t('closeTab', { name: host.title }),
    message: t('linkedCloseHost', {
      name: linked.map((tab) => tab.title).join(', '),
      document: documentName(host.id),
    }),
    confirm: t('linkedCloseAnyway'),
  })
}
