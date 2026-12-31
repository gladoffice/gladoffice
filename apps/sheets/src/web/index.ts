// SPDX-License-Identifier: Apache-2.0
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
import { applyAiPanelPrefs, installScreenTips } from '@gladoffice/ui'
import { App } from '../renderer/App'
import { LocaleProvider, setModuleLang, t } from '../renderer/i18n/locale'
import { installCanvasFontFallback, registerCellDingbats } from '../renderer/cell-font-fallback'
import { mountChrome } from '../chrome/mount'
import { loadLanguage, onLanguageReady } from '../chrome/i18n'
import { installDocumentFontTail } from './lazy-fonts'
import { createSheetsBridge } from './bridge'
import { createSheetsAgentBinding } from '../renderer/ai/shared-agent-binding'
import { installEditorFocusGuard } from './editor-focus-guard'
import { sheetsControlHooks } from './control-hooks'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@univerjs/preset-sheets-core/lib/index.css'
import { linkHost } from '../renderer/link-host'
import { frontHost } from '../renderer/rest-behind'
import '../renderer/styles.css'
import '../renderer/unit-fields.css'
import '@gladoffice/ui/fonts/office.css'

/** Executed in the shell's per-tab iframe; no global styles/API leak to another tab. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  container.id = 'root'
  const lang = isLang(context.lang) ? context.lang : 'en'
  // English is bundled; any other language's dictionaries load first (First open)
  await loadLanguage(lang)
  setModuleLang(lang)
  container.textContent = t('appOpeningWorkbook')
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
  installScreenTips()
  installCanvasFontFallback()
  installDocumentFontTail()
  // the alias faces load with the cells that use them (loadCellFonts)
  await registerCellDingbats()
  // Chromium rejects with NetworkError when the bundled face cannot be fetched
  // (e.g. a first offline open before fonts were cached). Measuring with a
  // fallback face beats refusing to open the workbook.
  await document.fonts.load('16px Calibri', '0123456789').catch(() => {})
  // an xls or ods converting shows its progress over the opening message
  const bridge = await createSheetsBridge(context, {
    container,
    delimited: {
      prepare: () => frame.chrome.actions.prepareDelimitedSave(),
      choose: async (format, onProgress) =>
        (await import('./text-save')).chooseDelimitedSave(frame.chrome, format, onProgress),
      request: (format, source) => frame.chrome.actions.textSaveRequest(format, source),
      fullLoad: () => frame.chrome.actions.fullLoad(),
    },
  })
  applyAiPanelPrefs(await window.desktopApi.getAiPanelPrefs())
  container.textContent = ''
  // its key listener sees a chord before the chrome's routes it to the grid
  const stopFocusGuard = installEditorFocusGuard()
  // The Svelte frame first: Univer starts inside it, and its key listeners must
  // precede Univer's. React then runs the controller and the panels that stay React.
  const frame = mountChrome(container, lang, context.platform.app !== undefined)
  frame.chrome.docInfo = bridge.docInfo
  frame.chrome.captureTexts = async () => (await import('./workbook-texts')).captureTexts(bridge)
  frame.chrome.confirm = (message, confirm) =>
    context.platform.dialogs.confirm(message, { confirm })
  // The island runtime announces a switch as `gladoffice-lang-changed`; once its
  // dictionaries have loaded, this and the React LocaleProvider switch in one task.
  const stopLang = onLanguageReady((next) => {
    setModuleLang(next)
    frame.chrome.lang = next
  })
  // the shell's linked tabs (docs/spec/image-editor.md, Linked tab)
  linkHost.openLinked = context.openLinked
  linkHost.openNew = context.openNew
  linkHost.chartFilm = context.chartFilm
  linkHost.readChartFilm = context.readChartFilm
  // behind another tab the grid rests (docs/spec/shell.md, Background tabs rest)
  frontHost.signal = context.front
  const reactHost = container.appendChild(document.createElement('div'))
  const agentBinding = context.agentSessionId
    ? createSheetsAgentBinding(
        context.agentSessionId,
        bridge.edits,
        context.agentHost,
        context.openNew,
      )
    : undefined
  const root = createRoot(reactHost)
  const render = (aiAvailable: boolean) =>
    root.render(
      React.createElement(LocaleProvider, {
        initial: lang,
        children: React.createElement(App, {
          aiAvailable,
          queuedWorkbookAtBoot: true,
          chrome: frame.chrome,
          ...(agentBinding ? { agentBinding } : {}),
        }),
      }),
    )
  render(false)
  let disposed = false
  return {
    ...(agentBinding ? { agent: agentBinding.surface } : {}),
    ...(agentBinding
      ? {
          releaseAgentSelection: (selectionId: string) =>
            agentBinding.releaseSelection(selectionId),
          navigateAgentLink: (href: string) => agentBinding.navigate(href),
        }
      : {}),
    setAi(available) {
      frame.chrome.aiAvailable = available
      render(available)
    },
    save: bridge.save,
    saveFormats: bridge.saveFormats,
    // the cell fonts an export draws in another face (docs/spec/font-embedding.md, 10)
    fontEmbedding: bridge.fontEmbedding,
    // Inspect document's Edit… (docs/spec/document-info.md, Editors)
    documentProperties: () => frame.chrome.openDialog({ kind: 'document-properties' }),
    // the workspace control's history and exports, as the QAT and File › Export run them
    ...sheetsControlHooks(
      () => frame.chrome.actions,
      bridge,
      () => disposed,
    ),
    focus: () => {
      window.focus()
      // on the body the arrows and typing would go nowhere (after a dialog of the shell)
      if (document.activeElement === document.body) frame.chrome.actions.focusGrid()
    },
    dispose: () => {
      disposed = true
      if (linkHost.openLinked === context.openLinked) linkHost.openLinked = undefined
      if (linkHost.openNew === context.openNew) linkHost.openNew = undefined
      if (linkHost.chartFilm === context.chartFilm) linkHost.chartFilm = undefined
      if (linkHost.readChartFilm === context.readChartFilm) linkHost.readChartFilm = undefined
      agentBinding?.dispose()
      stopLang()
      root.unmount()
      stopFocusGuard()
      frame.destroy()
      bridge.dispose()
    },
  }
}
