// SPDX-License-Identifier: Apache-2.0
import { createCommandRegistry, type DocsCommandRegistry } from '@gladoffice/docs-core/commands'
import { SHORTCUTS } from './shortcuts'

export interface DocumentActions {
  hasDocument(): boolean
  print(): void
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

export function documentFileItems(commands: DocsCommandRegistry) {
  return ['print', 'export-html', 'preferences', 'shortcuts'].map((id, index) => {
    const state = commands.state(id)
    return {
      label: state.label,
      disabled: !state.enabled,
      shortcut: SHORTCUTS.find((shortcut) => shortcut.id === id)?.keys,
      separatorBefore: index === 0 || index === 2,
      onSelect: () => commands.execute(id),
    }
  })
}
