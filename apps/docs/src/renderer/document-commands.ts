// SPDX-License-Identifier: Apache-2.0
import { IS_MAC } from '@gladoffice/i18n'
import { createCommandRegistry, type DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { SHORTCUTS } from './shortcuts'
import { t } from '@gladoffice/docs-core/i18n/locale'

interface DocumentActions {
  hasDocument(): boolean
  print(): void
  /** Hosts that write PDF bytes themselves (docs/spec/docs-pdf-export.md) */
  exportPdf?(): Promise<boolean | void>
  exportImages?(): Promise<boolean | void>
  exportHtml(format?: 'single' | 'folder'): Promise<boolean | void>
  /** EPUB through @gladoffice/ebook (docs/spec/viewers.md, Docs and Markdown export to EPUB) */
  exportEpub?(): Promise<boolean | void>
  /** File › Mail merge… (docs/spec/cli-merge.md, In Docs) */
  mailMerge?(): void
  /** File › Document properties… (docs/spec/font-embedding.md, 2) */
  documentProperties?(): void
  preferences(): void
  shortcuts(): void
  zoom(direction: -1 | 0 | 1): void
  canIndent(): boolean
  hangingIndent(direction: -1 | 1): boolean | void
  /** Insert › Equation (docs/spec/equations.md, Typing LaTeX in Docs) */
  insertEquation?(): void
  canInsertEquation?(): boolean
}

/** File launchers and browser keys share the same capabilities in either UI. */
export function createDocumentCommands(actions: DocumentActions): DocsCommandRegistry {
  return createCommandRegistry([
    {
      id: 'print',
      labelKey: 'appPrintTitle',
      scope: 'document',
      shortcuts: [{ code: 'KeyP', modifier: 'mod' }],
      enabled: actions.hasDocument,
      run: actions.print,
    },
    ...(actions.exportPdf
      ? [
          {
            id: 'export-pdf',
            labelKey: 'appExportPdf' as const,
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.exportPdf,
          },
        ]
      : []),
    ...(actions.exportImages
      ? [
          {
            id: 'export-images',
            labelKey: 'appExportImages' as const,
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.exportImages,
          },
        ]
      : []),
    {
      id: 'export-html',
      labelKey: 'appExportHtmlSingle',
      scope: 'document',
      enabled: actions.hasDocument,
      run: () => actions.exportHtml('single'),
    },
    {
      id: 'export-html-folder',
      labelKey: 'appExportHtmlFolder',
      scope: 'document',
      enabled: actions.hasDocument,
      run: () => actions.exportHtml('folder'),
    },
    ...(actions.exportEpub
      ? [
          {
            id: 'export-epub',
            labelKey: 'appExportEpub' as const,
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.exportEpub,
          },
        ]
      : []),
    ...(actions.mailMerge
      ? [
          {
            id: 'mail-merge',
            labelKey: 'appMergeMenu' as const,
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.mailMerge,
          },
        ]
      : []),
    ...(actions.documentProperties
      ? [
          {
            id: 'document-properties',
            labelKey: 'appDocPropsMenu' as const,
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.documentProperties,
          },
        ]
      : []),
    {
      id: 'preferences',
      labelKey: 'appPrefsTitle',
      scope: 'document',
      run: actions.preferences,
    },
    {
      id: 'shortcuts',
      labelKey: 'appScTitle',
      scope: 'document',
      shortcuts: [{ code: 'Slash', modifier: 'mod' }],
      run: actions.shortcuts,
    },
    ...(
      [
        ['zoom-in', 'ribbonZoomIn', 'Equal', 1],
        ['zoom-out', 'ribbonZoomOut', 'Minus', -1],
        ['zoom-100', 'ribbonZoom100Tip', 'Digit0', 0],
      ] as const
    ).map(([id, labelKey, code, direction]) => ({
      id,
      labelKey,
      scope: 'document' as const,
      shortcuts: [{ code, modifier: 'mod' as const }],
      enabled: actions.hasDocument,
      run: () => actions.zoom(direction),
    })),
    ...(actions.insertEquation
      ? [
          {
            id: 'equation',
            labelKey: 'appInsertEquation' as const,
            // Word's keys: Alt+=, and ⌃= in Word for Mac (⌥= types ≠ there)
            shortcuts: [
              IS_MAC
                ? { code: 'Equal', modifier: 'control' as const }
                : { code: 'Equal', alt: true },
            ],
            enabled: () => actions.canInsertEquation?.() ?? true,
            run: actions.insertEquation,
          },
        ]
      : []),
    ...(
      [
        ['hanging-indent', 'appScHangingIndent', 'BracketRight', 1],
        ['hanging-indent-off', 'appScHangingIndentOff', 'BracketLeft', -1],
      ] as const
    ).map(([id, labelKey, code, direction]) => ({
      id,
      labelKey,
      shortcuts: [{ code, modifier: 'mod' as const, alt: true, shift: true }],
      enabled: actions.canIndent,
      run: () => actions.hangingIndent(direction),
    })),
  ])
}

const FILE_ITEMS = [
  'print',
  'export-pdf',
  'export-images',
  'export-html',
  'export-html-folder',
  'export-epub',
  'mail-merge',
  'document-properties',
  'preferences',
  // Keyboard Shortcuts is the status bar's button and Ctrl/⌘+/ (editors.md, Keyboard
  // shortcuts button), in no menu
]
/** File menu items that act on the open document (the rest work without one). */
const DOCUMENT_ITEMS = new Set([
  'print',
  'export-pdf',
  'export-images',
  'export-html',
  'export-html-folder',
  'export-epub',
  'mail-merge',
  'document-properties',
])

export function documentFileItems(commands: DocsCommandRegistry) {
  const present = new Set(commands.list().map((state) => state.id))
  const item = (id: string) => {
    const state = commands.state(id)
    return {
      label: state.label,
      // the row's command id, by which tests and command search find it
      command: `file.${id}`,
      disabled: !state.enabled,
      shortcut: SHORTCUTS.find((shortcut) => shortcut.id === id)?.keys,
      separatorBefore: id === 'print' || id === 'preferences',
      document: DOCUMENT_ITEMS.has(id),
      onSelect: () => commands.execute(id),
    }
  }
  const children = ['export-html', 'export-html-folder', 'export-epub']
    .filter((id) => present.has(id))
    .map(item)
  return FILE_ITEMS.filter(
    (id) => id !== 'export-html-folder' && id !== 'export-epub' && present.has(id),
  ).map((id) =>
    id === 'export-html'
      ? {
          label: t('appExport'),
          command: 'file.export',
          disabled: children.every((child) => child.disabled),
          document: true,
          children,
          onSelect: async () => false,
          separatorBefore: false,
          shortcut: undefined,
        }
      : { ...item(id), children: undefined },
  )
}
