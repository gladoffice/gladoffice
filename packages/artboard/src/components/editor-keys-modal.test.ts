// SPDX-License-Identifier: Apache-2.0
// The editors' own keys and clipboard never reach the document behind a modal dialog
// (docs/spec/editors/design.md, Template library in the editor): every window or document
// keydown, keyup, paste, copy and cut handler of the editor goes through the one guard,
// `inModal` (@gladoffice/ui/modal), or is listed here with the reason it needs none.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const src = join(dirname(fileURLToPath(import.meta.url)), '..')

/** file (from src) → why its handler needs no guard */
const EXEMPT: Record<string, string> = {
  'components/canvas/middlePaste.ts': 'only blocks a middle-click paste',
  'components/dialogs/ChoiceDialog.svelte': 'its own dialog, Escape only',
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

/** a named handler: `addEventListener('keydown', name` or `onkeydown={name}` on window or document */
const NAMED =
  /(?:\b(?:window|document|win)\.addEventListener\(\s*['"](?:keydown|keyup|paste|copy|cut)['"],\s*|<svelte:(?:window|document)[^>]*\bon(?:keydown|keyup|paste|copy|cut)=\{)([A-Za-z_$][\w$]*)\s*[,)}]/g

/** a handler's text and file: its definition, up to the next one at its indentation, here or in the module it comes from */
function handlerText(file: string, name: string): { text: string; file: string } | undefined {
  const text = readFileSync(file, 'utf8')
  const def = new RegExp(
    `^([ \\t]*)(?:export\\s+)?(?:async\\s+)?(?:function\\s+${name}\\b|(?:const|let)\\s+${name}\\s*=)`,
    'm',
  ).exec(text)
  if (def) {
    const rest = text.slice(def.index + def[0].length)
    const next = new RegExp(
      `^${def[1]}(?:export\\s+)?(?:async\\s+)?(?:function|const|let)\\b|^</script>`,
      'm',
    ).exec(rest)
    return { text: rest.slice(0, next?.index), file }
  }
  // `name` or `other as name`, from a module of the editor or of @gladoffice/ui
  const [, other, from] =
    new RegExp(
      `import\\s*\\{[^}]*?(?:\\b(\\w+)\\s+as\\s+)?\\b${name}\\b[^}]*\\}\\s*from\\s*['"]((?:\\.|@gladoffice/ui/)[^'"]+)['"]`,
    ).exec(text) ?? []
  if (!from) return undefined
  const base = from.startsWith('.')
    ? join(dirname(file), from)
    : join(src, '../../ui/src', from.slice('@gladoffice/ui/'.length))
  const target = [base, `${base}.ts`, `${base}/index.ts`].find(
    (path) => /\.(ts|svelte)$/.test(path) && existsSync(path),
  )
  return target ? handlerText(target, other ?? name) : undefined
}

/** `file: handler` → why it needs no guard */
const EXEMPT_HANDLERS: Record<string, string> = {
  // a key let go must end what it held, or the state sticks after the dialog
  'components/canvas/CanvasViewport.svelte: up': 'Space let go ends the pan',
  'components/shortcuts.ts: onKeyUp': 'an arrow let go ends the nudge',
}

/** the handler checks inModal, itself or in a function it calls (one its module imports too) */
function guarded(file: string, name: string): boolean {
  const own = handlerText(file, name)
  if (!own) return false
  if (own.text.includes('inModal(')) return true
  return [...own.text.matchAll(/\b([A-Za-z_$][\w$]*)\(/g)].some(
    ([, called]) => called !== name && !!handlerText(own.file, called!)?.text.includes('inModal('),
  )
}

it('each named key and clipboard handler checks inModal itself, also one defined in another module', () => {
  const unguarded: string[] = []
  for (const file of files(join(src, 'components'))) {
    const at = relative(src, file).split('\\').join('/')
    if (EXEMPT[at]) continue
    for (const [, name] of readFileSync(file, 'utf8').matchAll(NAMED))
      if (!EXEMPT_HANDLERS[`${at}: ${name}`] && !guarded(file, name!))
        unguarded.push(`${at}: ${name}`)
  }
  expect(unguarded).toEqual([])
})
