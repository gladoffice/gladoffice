// SPDX-License-Identifier: Apache-2.0
// The Tools page's shortcuts to what the editors do already (docs/spec/tools.md, Shortcuts): a file
// is asked for and its editor opens at the function. The name is `short_<id>` (locales/en.ts).
import type { EditorKind } from '@gladoffice/platform'
import { inputFiles } from '@gladoffice/platform/browser'
import { Combine, Eraser, ImageDown, Mic, ScanText } from 'lucide'
import { homeCategories } from '../file-kind'
import { createNewFrom } from '../lib/new-link.svelte'
import { activeTab, openFilesIn, workspace } from '../lib/workspace.svelte'

/** how long an editor may take to open its file and offer the function */
const WAIT_MS = 60_000
const POLL_MS = 200

const pause = () => new Promise((done) => setTimeout(done, POLL_MS))

/** opens the picked files in `kind` and presses `command` (a `data-command`) in the one in front */
async function openAt(kind: EditorKind, command: string): Promise<void> {
  const before = workspace.active
  await openFilesIn(kind)
  const tab = activeTab()
  if (!tab || tab.id === before || tab.kind !== kind) return
  // the function is off while the editor reads the file; whoever goes elsewhere is left alone
  for (
    const end = Date.now() + WAIT_MS;
    Date.now() < end && workspace.active === tab.id && tab.failure === undefined;
    await pause()
  ) {
    const control = tab.mounted ? tab.agentMount?.control : undefined
    const reply = await control?.showControl?.({ id: command, run: true }).catch(() => undefined)
    if (reply?.ok && reply.value.shown) return
  }
}

async function mergePdfs(): Promise<void> {
  const files = await inputFiles({ accept: ['.pdf'], multiple: true })
  if (files.length)
    await createNewFrom(
      homeCategories.find(({ id }) => id === 'pdf')!,
      files,
    )
}

export const shortcuts = [
  { id: 'merge-pdf', icon: Combine, run: mergePdfs },
  // Batch convert makes pictures smaller, many at once: WebP with a quality and a size
  {
    id: 'compress-pictures',
    icon: ImageDown,
    // 80, not the Image editor's 90: about half of a photo's JPEG, where 90 saves a quarter to a third
    href: '#/convert?to=webp&from=jpg,jpeg,png,webp,avif,heic,bmp,tif,tiff&quality=80',
  },
  {
    id: 'remove-background',
    icon: Eraser,
    run: () => openAt('image', 'image.image.remove-background'),
  },
  { id: 'picture-text', icon: ScanText, run: () => openAt('image', 'image.image.recognise-text') },
  { id: 'recording-text', icon: Mic, run: () => openAt('audio', 'edit.transcribe') },
] as const
