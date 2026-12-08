// SPDX-License-Identifier: Apache-2.0
// The guides and each app's keyboard page (docs/spec/help-site.md, Guide pages).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadDocsStrings, translate } from '@gladoffice/docs-core/i18n/locale'
import { SHORTCUTS as DOCS_ROWS } from '@gladoffice/docs/src/renderer/shortcuts.ts'
import { shortcutList as docsList } from '@gladoffice/docs/src/shortcut-list.ts'
import { sheetsShortcutRows } from '@gladoffice/sheets/src/chrome/shortcuts/rows.ts'
import { shortcutList as sheetsList } from '@gladoffice/sheets/src/chrome/shortcuts/shortcut-list.ts'
import { shortcutList as pdfList } from '@gladoffice/pdf/shortcut-list'
import { shortcutList as artboardList } from '@gladoffice/artboard/shortcut-list'
import { shortcutList as imageList } from '@gladoffice/image-editor/shortcut-list'
import { shortcutList as svgList } from '@gladoffice/svg/shortcut-list'
import { shortcutList as musicList } from '@gladoffice/music/shortcut-list'
import { shortcutList as textList } from '@gladoffice/code/shortcut-list'
import { shortcutList as audioList } from '@gladoffice/audio/shortcut-list'
import { makeContent, pagesOf } from '../src/help/lib/content'
import { CONTENT } from '../src/help/lib/content-files'
import { NOT_GUIDE_IDS, pathOf } from '../src/help/lib/links'
import {
  formatIssue,
  repeatedSentences,
  validatePage,
  type GuidePage,
} from '../src/help/lib/schema'
import { GUIDE_ORDER, SHORTCUT_APPS, joinLists, type ListGroup } from '../src/help/lib/shortcuts'

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const rowsOf = (groups: readonly ListGroup[]) => groups.flatMap((g) => g.rows)

describe('help guides', () => {
  it('a guide lives at /help/<id>, the language first, and no guide id is an index or kind name', () => {
    expect(pathOf('guides/ai', 'en')).toBe('/help/ai')
    expect(pathOf('guides/ai', 'de')).toBe('/de/help/ai')
    expect(pathOf('shortcuts/doc', 'en')).toBe('/help/shortcuts/doc')
    expect(pathOf('shortcuts/doc', 'zh-TW')).toBe('/zh-TW/help/shortcuts/doc')
    const guide = CONTENT.byId.get('guides/ai')!.en
    for (const id of NOT_GUIDE_IDS) {
      const content = makeContent({
        'en/pages.json': CONTENT.index.en,
        [`en/guides/${id}.json`]: guide,
      })
      expect(content.issues.map(formatIssue).join(), id).toContain('is an index or kind name')
    }
  })

  it('every guide matches its schema and every English fact and step names a source', () => {
    const guides = pagesOf(CONTENT, 'guides')
    expect(guides.map((p) => p.key).sort()).toEqual(
      GUIDE_ORDER.filter((id) => id !== 'desktop')
        .slice()
        .sort(),
    )
    expect(CONTENT.issues.filter((i) => i.file.includes('/guides/')).map(formatIssue)).toEqual([])
    // a step without its sources is refused, and so is a guide with nothing to say
    const page = structuredClone(CONTENT.byId.get('guides/ai')!.en) as GuidePage
    delete (page.sections![0]!.steps![0] as { src?: string[] }).src
    expect(
      validatePage('guides', page, { file: 'f', english: true }).map((i) => i.reason),
    ).toContain('is missing: every English fact names a source')
    const empty = { ...CONTENT.byId.get('guides/ai')!.en, sections: undefined }
    expect(
      validatePage('guides', empty, { file: 'f', english: true }).map((i) => i.reason),
    ).toContain('a guide needs sections, questions or both')
    // the held desktop guide matches the shape too, ready to move in
    const held = JSON.parse(
      readFileSync(
        join(REPO, 'apps/styles-site/src/help/content-held/en/guides/desktop.json'),
        'utf8',
      ),
    )
    expect(
      validatePage('guides', held, { file: 'desktop', english: true }).map(formatIssue),
    ).toEqual([])
  })

  it("a guide's Opens and Saves rows are its apps' Home card formats", () => {
    // the rows are generated (APPS.formatsOf); the page names only the apps
    const guide = CONTENT.byId.get('guides/office-files')!.en as GuidePage
    expect(guide.apps).toEqual(['doc', 'sheet', 'slides'])
    const template = readFileSync(
      join(REPO, 'apps/styles-site/src/help/pages/[...lang]/help/[guide].astro'),
      'utf8',
    )
    expect(template).toContain('APPS.formatsOf(slug as AppSlug)')
    expect(JSON.stringify(guide)).not.toMatch(/"(?:opens|saves)"/)
  })

  it("the hub's moved sections are said only in their guides", () => {
    const moved = [
      'Using the keyboard',
      'AI on your own coding agent',
      'Copy the prompt to your own AI tool',
      'Built-in AI models',
    ]
    const hub = CONTENT.index.en.hub.sections.map((s) => s.h2)
    expect(hub).toEqual(['How these pages are written'])
    const h2s = pagesOf(CONTENT, 'guides').flatMap((p) => (p.en.sections ?? []).map((s) => s.h2))
    for (const h2 of moved)
      expect(
        h2s.filter((x) => x === h2),
        h2,
      ).toHaveLength(1)
    expect(
      repeatedSentences([
        ['pages.json', CONTENT.index.en],
        ...CONTENT.pages.map((p) => [p.id, p.en] as [string, unknown]),
      ]),
    ).toEqual([])
  })

  it('the hub and the Help menu list every guide', () => {
    const hub = readFileSync(
      join(REPO, 'apps/styles-site/src/help/pages/[...lang]/help.astro'),
      'utf8',
    )
    expect(hub).toContain('id="guides"')
    expect(hub).toContain('GUIDE_ORDER')
    for (const page of pagesOf(CONTENT, 'guides'))
      expect(GUIDE_ORDER as readonly string[], page.key).toContain(page.key)
    const data = readFileSync(join(REPO, 'apps/styles-site/scripts/help-data.ts'), 'utf8')
    expect(data).toContain('label: s.wayGuides')
  })
})

describe('keyboard pages', () => {
  it('every editor with a Keyboard shortcuts button has a shortcuts page, and only those', () => {
    // the packages whose bottom bar draws the shared button (editors.md, Keyboard shortcuts button)
    const roots = [
      'apps/docs',
      'apps/sheets',
      'apps/pdf',
      'packages/artboard',
      'packages/image-editor',
      'apps/svg',
      'apps/music',
      'apps/code',
      'apps/audio',
    ]
    const withButton = roots.filter((root) =>
      readdirSync(join(REPO, root, 'src'), { recursive: true })
        .map(String)
        .some(
          (f) =>
            f.endsWith('.svelte') &&
            readFileSync(join(REPO, root, 'src', f), 'utf8').includes('<ShortcutsButton'),
        ),
    )
    expect(withButton.sort()).toEqual(
      [
        'apps/audio',
        'apps/code',
        'apps/docs',
        'apps/music',
        'apps/pdf',
        'apps/sheets',
        'apps/svg',
        'packages/artboard',
        'packages/image-editor',
      ].sort(),
    )
    // the artboard's button serves four apps
    expect([...SHORTCUT_APPS]).toEqual([
      'doc',
      'sheet',
      'slides',
      'pdf',
      'design',
      'site',
      'movie',
      'image',
      'svg',
      'text',
      'music',
      'audio',
    ])
  })

  it("a shortcuts page lists every row of the app's own list, with Windows and Linux and Mac keys", async () => {
    // each list has every row of its editor's table (the Linux test run is Windows and Linux)
    expect(rowsOf(await docsList('en'))).toHaveLength(DOCS_ROWS.length)
    expect(rowsOf(await sheetsList('en'))).toHaveLength(sheetsShortcutRows(false, false).length)
    expect(rowsOf(await pdfList('en')).length).toBeGreaterThan(20)
    for (const kind of ['deck', 'design', 'site', 'video'])
      expect(rowsOf(await artboardList('en', kind)).length, kind).toBeGreaterThan(40)
    for (const list of [imageList, svgList, musicList, textList, audioList])
      expect(rowsOf(await list('en')).every((r) => r.label && r.keys.length)).toBe(true)
    // one group each, every row of the dialog's two columns (shortcut-rows.ts)
    expect(await textList('en')).toHaveLength(1)
    expect(rowsOf(await textList('en')).map((r) => r.id)).toContain('regions')
    expect(rowsOf(await audioList('en')).map((r) => r.id)).toEqual(
      expect.arrayContaining(['playPause', 'redo', 'regions']),
    )
    // Code & Text's row names have no English in its dictionary at run time (shortcut-rows.ts)
    expect(rowsOf(await textList('en')).find((r) => r.id === 'findNext')!.label).toBe('Find next')
    // the two systems joined: a row only one system has keeps an empty column, never a gap
    const win: ListGroup[] = [
      {
        title: 'Edit',
        rows: [
          { id: 'undo', label: 'Undo', keys: ['Ctrl+Z'] },
          { id: 'next', label: 'Next placeholder', keys: ['Ctrl+Enter'] },
        ],
      },
    ]
    const mac: ListGroup[] = [
      { title: 'Edit', rows: [{ id: 'undo', label: 'Undo', keys: ['⌘Z'] }] },
    ]
    const app: ListGroup[] = [
      {
        title: 'Edit',
        rows: [
          { id: 'undo', label: 'Undo', keys: ['Ctrl+Z'] },
          { id: 'next', label: 'Next placeholder', keys: ['Ctrl+Page Down'] },
        ],
      },
    ]
    expect(joinLists(win, mac, app)).toEqual([
      {
        title: 'Edit',
        rows: [
          { label: 'Undo', win: ['Ctrl+Z'], mac: ['⌘Z'] },
          { label: 'Next placeholder', win: ['Ctrl+Enter'], mac: [], app: ['Ctrl+Page Down'] },
        ],
      },
    ])
    // and the built data, when there is one, has every app in every language
    const cache = join(REPO, 'apps/styles-site/.cache/help.json')
    if (!existsSync(cache)) return
    const { shortcuts } = JSON.parse(readFileSync(cache, 'utf8')) as {
      shortcuts: Record<string, Record<string, { rows: { win: string[]; mac: string[] }[] }[]>>
    }
    for (const app of SHORTCUT_APPS) {
      expect(Object.keys(shortcuts[app]!), app).toHaveLength(21)
      for (const row of shortcuts[app]!.en!.flatMap((g) => g.rows))
        expect(row.win.length + row.mac.length, app).toBeGreaterThan(0)
    }
    // each page has its own editor's list
    const labels = (app: string) =>
      shortcuts[app]!.en!.flatMap((g) => g.rows.map((r) => (r as { label?: string }).label))
    expect(labels('text')).toContain('Find next')
    expect(labels('audio')).toContain('Play or pause')
  })

  it("a shortcuts page names its rows in the page's language, from the app's dictionary", async () => {
    await loadDocsStrings('de')
    const undo = rowsOf(await docsList('de')).find((r) => r.id === 'undo')!
    expect(undo.label).toBe(translate('de', 'appUndo'))
    expect(undo.label).not.toBe(translate('en', 'appUndo'))
    // and its keys in the language's key names, as the app shows them
    expect(rowsOf(await docsList('de')).find((r) => r.id === 'save-as')!.keys[0]).toContain(
      'Umschalt',
    )
    // the key-table lists of Code & Text and Audio too
    expect(rowsOf(await textList('de')).find((r) => r.id === 'find')!.label).toBe('Suchen')
    expect(rowsOf(await audioList('de')).find((r) => r.id === 'cut')!.label).toBe('Ausschneiden')
  })

  it('the Document shortcuts page marks the AI commands as needing AI set up', async () => {
    const ai = rowsOf(await docsList('en')).filter((r) => r.ai)
    expect(ai.length).toBe(DOCS_ROWS.filter((d) => d.ai).length)
    expect(ai.length).toBeGreaterThan(0)
    expect(
      joinLists(await docsList('en'), await docsList('en'))
        .flatMap((g) => g.rows)
        .filter((r) => r.ai),
    ).toHaveLength(ai.length)
    const template = readFileSync(
      join(REPO, 'apps/styles-site/src/help/pages/[...lang]/help/shortcuts/[slug].astro'),
      'utf8',
    )
    expect(template).toContain('row.ai && <span class="tag">{s.shortcutsNeedsAi}</span>')
  })
})
