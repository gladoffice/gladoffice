// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tabs, the shell's part (docs/spec/shell.md, Linked tabs): a tab opened on a part
 * of another tab's document (a picture, a page's music, a sound clip, a 3D model) whose Save
 * writes it back there.
 * Loaded when an editor first opens one; the links live in memory only.
 */
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { editorKinds, linkedKindFor } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import type { EditorToShell } from '../protocol'
import { askConfirm } from './dialogs.svelte'
import { messageForError } from './error-message'
import { notify } from './notices.svelte'
import {
  autosave,
  createTab,
  findTab,
  releaseCapture,
  removeOwnRecovery,
  saveTab,
  savedMessage,
  serialize,
  settleSaved,
  unchangedSince,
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

/** Save in a linked tab: the host writes the tab's content into its document. */
export async function saveLinked(tab: Tab): Promise<boolean> {
  const link = tab.link
  const host = link && findTab(link.hostId)
  if (!link || !host) return saveTab(tab)
  tab.saving = true
  // registered before anything is awaited, so the host closing at any point answers it
  // (docs/spec/agent-rpc.md, A capture is a copy)
  const requestId = crypto.randomUUID()
  let settle!: (answer: Outcome) => void
  const answered = new Promise<Outcome>((resolve) => (settle = resolve))
  pending.set(requestId, { hostId: host.id, resolve: settle })
  let taken: Awaited<ReturnType<typeof serialize>> | undefined
  try {
    await tab.recovery.pause()
    // the tab's busy ring paints before the editor starts its capture
    await nextPaint()
    taken = await serialize(tab)
    const { notices: _notices, saveAsFormat: _format, ...file } = taken.file
    if (pending.has(requestId))
      host.send({ type: 'linked-save', requestId, linkId: link.linkId, file })
    const answer = await answered
    const notices = noticesOf(tab)
    if (answer.outcome === 'gone') {
      notify(() => t(notices.gone, { document: host.title }), true, {
        label: () => t('saveAs'),
        run: () => void saveTab(tab, true),
      })
      return false
    }
    if (answer.outcome === 'failed') throw new Error(answer.message || t('editorNotReady'))
    if (unchangedSince(tab, taken)) await removeOwnRecovery(tab)
    // after the last await: an edit reported meanwhile, or the host closing, keeps the tab
    // unsaved
    settleSaved(tab, taken)
    const saved = savedMessage(tab, taken, file, !tab.dirty)
    if (saved) tab.send(saved)
    notify(() => t(notices.updated), false, {
      label: () => t('linkedUndo'),
      run: () => findTab(host.id)?.send({ type: 'linked-undo' }),
    })
    return true
  } catch (error) {
    if (!isPlatformCancellation(error))
      notify(() => t('saveFailed', { name: tab.title, error: messageForError(error) }), true)
    return false
  } finally {
    pending.delete(requestId)
    tab.saving = false
    releaseCapture(tab, taken)
    tab.recovery.resume()
    if (tab.dirty && !tab.closed) void autosave(tab)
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
  for (const tab of linked) {
    tab.link = undefined
    // a change no capture holds: a save of the link that lands later leaves it unsaved
    tab.shellChanges += 1
    tab.dirty = true
    // Save asks where: its file exists nowhere yet
    tab.saveAsFirst = true
    tab.hasOwnFile = false
  }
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
