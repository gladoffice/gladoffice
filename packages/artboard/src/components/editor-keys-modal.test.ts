// SPDX-License-Identifier: Apache-2.0
// The editors' own keys and clipboard never reach the document behind a modal dialog
// (docs/spec/editors/design.md, Template library in the editor): every window or document
// keydown, keyup, paste, copy and cut handler of the editor goes through the one guard,
// `inModal` (@gladoffice/ui/modal), or is listed here with the reason it needs none.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const src = join(dirname(fileURLToPath(import.meta.url)), '..')

/** file (from src) → why its handler needs no guard */
const EXEMPT: Record<string, string> = {
  'components/canvas/middlePaste.ts': 'only blocks a middle-click paste',
  'components/OverlayHost.svelte': 'its own dialog, Escape only',
  'components/fly-through/FlyThroughMode.svelte': 'Escape only, which a modal stops',
  'components/fly-through/model/PageObject.svelte': 'Escape only, which a modal stops',
  'components/panels/living/LivingPanel.svelte': 'Escape only, which a modal stops',
  'components/ui/Popover.svelte': 'an open popover, which no modal covers',
  'components/video/KeyframePopover.svelte': 'an open popover, which no modal covers',
  'components/video/audio/AddClipMenu.svelte': 'an open menu, which no modal covers',
  'components/responsive/FocalPicker.svelte': 'an open picker, which no modal covers',
  'gallery/FilterPopover.svelte': "the library's own filter popover",
  'gallery/TemplatePreview.svelte': "the library's own preview",
  'stylepicker/StylePicker.svelte': 'an open picker, which no modal covers',
  'components/video/PlayFullScreen.svelte': 'a full-screen show, nothing over it',
  'components/dialogs/PresentMode.svelte': 'a full-screen show, nothing over it',
  'components/dialogs/WebPresent.svelte': 'a full-screen show, nothing over it',
  'components/dialogs/AudienceSlide.svelte': 'a full-screen show, nothing over it',
  'components/dialogs/PresenterPanel.svelte': "the presenter's window",
  'components/dialogs/PresenterView.svelte': "the presenter's window",
}

const LISTENER =
  /(?:\b(?:window|document|win)\.|(?<![.\w]))addEventListener\(\s*['"](?:keydown|keyup|paste|copy|cut)['"]|<svelte:(?:window|document)[^>]*\bon(?:keydown|keyup|paste|copy|cut)=/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return files(path)
    return /\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : []
  })
}

it('every editor key and clipboard handler on window or document skips a modal dialog', () => {
  // the exported pages' own runtimes are not the editor
  const roots = ['components', 'gallery', 'stylepicker', 'library-insert.ts'].map((p) =>
    join(src, p),
  )
  const unguarded = roots
    .flatMap((root) => (root.endsWith('.ts') ? [root] : files(root)))
    .filter((file) => LISTENER.test(readFileSync(file, 'utf8')))
    .map((file) => relative(src, file).split('\\').join('/'))
    .filter((file) => !EXEMPT[file] && !readFileSync(join(src, file), 'utf8').includes('inModal('))
  expect(unguarded).toEqual([])
})
