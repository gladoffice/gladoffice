// SPDX-License-Identifier: Apache-2.0
import { createCommandRegistry, type DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { SHORTCUTS } from './shortcuts'

export interface DocumentActions {
  hasDocument(): boolean
  print(): void
  /** Hosts that write PDF bytes themselves (docs/spec/docs-pdf-export.md) */
  exportPdf?(): Promise<boolean | void>
  exportImages?(): Promise<boolean | void>
  exportHtml(): Promise<boolean | void>
  preferences(): void
  shortcuts(): void
  zoom(direction: -1 | 0 | 1): void
  canIndent(): boolean
  hangingIndent(direction: -1 | 1): boolean | void
}

/** File launchers and browser keys share the same capabilities in either UI. */
export function createDocumentCommands(actions: DocumentActions): DocsCommandRegistry {
  return createCommandRegistry([
    {
      id: 'print',
      labelKey: 'appPrintTitle',
      group: 'file',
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
            group: 'file',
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
            group: 'file',
            scope: 'document' as const,
            enabled: actions.hasDocument,
            run: actions.exportImages,
          },
        ]
      : []),
    {
      id: 'export-html',
      labelKey: 'appExportHtml',
      group: 'file',
      scope: 'document',
      enabled: actions.hasDocument,
      run: actions.exportHtml,
    },
    {
      id: 'preferences',
      labelKey: 'appPrefsTitle',
      group: 'file',
      scope: 'document',
      run: actions.preferences,
    },
    {
      id: 'shortcuts',
      labelKey: 'appScTitle',
      group: 'file',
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
      group: 'view',
      scope: 'document' as const,
      shortcuts: [{ code, modifier: 'mod' as const }],
      enabled: actions.hasDocument,
      run: () => actions.zoom(direction),
    })),
    ...(
      [
        ['hanging-indent', 'appScHangingIndent', 'BracketRight', 1],
        ['hanging-indent-off', 'appScHangingIndentOff', 'BracketLeft', -1],
      ] as const
    ).map(([id, labelKey, code, direction]) => ({
      id,
      labelKey,
      group: 'para',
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
  'preferences',
  'shortcuts',
]
/** File menu items that act on the open document (the rest work without one). */
const DOCUMENT_ITEMS = new Set(['print', 'export-pdf', 'export-images', 'export-html'])

export function documentFileItems(commands: DocsCommandRegistry) {
  const present = new Set(commands.list().map((state) => state.id))
  return FILE_ITEMS.filter((id) => present.has(id)).map((id, index) => {
    const state = commands.state(id)
    return {
      label: state.label,
      disabled: !state.enabled,
      shortcut: SHORTCUTS.find((shortcut) => shortcut.id === id)?.keys,
      separatorBefore: index === 0 || id === 'preferences',
      document: DOCUMENT_ITEMS.has(id),
      onSelect: () => commands.execute(id),
    }
  })
}
