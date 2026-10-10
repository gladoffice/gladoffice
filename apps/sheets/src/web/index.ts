// SPDX-License-Identifier: Apache-2.0
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle, EditorOutputReservation, Reply } from '@gladoffice/platform'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
import { applyAiPanelPrefs, installScreenTips, onShellLanguageChanged } from '@gladoffice/ui'
import { App } from '../renderer/App'
import { LocaleProvider, setModuleLang } from '../renderer/i18n/locale'
import { installCanvasFontFallback, registerCellFontAliases } from '../renderer/cell-font-fallback'
import { mountChrome } from '../chrome/mount'
import { installDocumentFontTail } from './lazy-fonts'
import { createSheetsBridge } from './bridge'
import { createSheetsAgentBinding } from '../renderer/ai/shared-agent-binding'
import { installEditorFocusGuard } from './editor-focus-guard'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/markdown.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/ai-scope-quote.css'
import '@univerjs/preset-sheets-core/lib/index.css'
import '../renderer/styles.css'
import '../../../docs/src/renderer/fonts/fonts.css'

/** Executed in the shell's per-tab iframe; no global styles/API leak to another tab. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  container.id = 'root'
  container.textContent = 'Opening spreadsheet engine…'
  const lang = isLang(context.lang) ? context.lang : 'en'
  setModuleLang(lang)
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
  installScreenTips()
  installCanvasFontFallback()
  installDocumentFontTail()
  await registerCellFontAliases()
  // Chromium rejects with NetworkError when the bundled face cannot be fetched
  // (e.g. a first offline open before fonts were cached). Measuring with a
  // fallback face beats refusing to open the workbook.
  await document.fonts.load('16px Calibri', '0123456789').catch(() => {})
  const bridge = await createSheetsBridge(context)
  const theme = await context.platform.settings.get('theme', 'system')
  if (theme !== 'system') document.documentElement.setAttribute('data-theme', theme)
  applyAiPanelPrefs(await window.desktopApi.getAiPanelPrefs())
  container.textContent = ''
  // The Svelte frame first: Univer starts inside it, and its key listeners must
  // precede Univer's. React then runs the controller and the panels that stay React.
  const frame = mountChrome(container, lang)
  // The island runtime announces a switch as `gladoffice-lang-changed`; the React
  // LocaleProvider hears the same event, so both halves switch in one task.
  const stopLang = onShellLanguageChanged((next) => {
    setModuleLang(next)
    frame.chrome.lang = next
  })
  const reactHost = container.appendChild(document.createElement('div'))
  const stopFocusGuard = installEditorFocusGuard()
  const agentBinding = context.agentSessionId
    ? createSheetsAgentBinding(context.agentSessionId, context.agentHost)
    : undefined
  const root = createRoot(reactHost)
  root.render(
    React.createElement(LocaleProvider, {
      initial: lang,
      children: React.createElement(App, {
        queuedWorkbookAtBoot: true,
        chrome: frame.chrome,
        sheetBody: frame.sheetBody,
        ...(agentBinding ? { agentBinding } : {}),
      }),
    }),
  )
  // While an AI output reservation is held the editor is inert: input waits
  // visibly instead of being dropped by the command gate.
  const initialInert = container.inert === true
  const outputLocks = new Set<EditorOutputReservation>()
  const updateInert = () => {
    container.inert = initialInert || outputLocks.size > 0
  }
  return {
    ...(agentBinding ? { agent: agentBinding.surface } : {}),
    ...(agentBinding
      ? {
          releaseAgentSelection: (selectionId: string) =>
            agentBinding.releaseSelection(selectionId),
          navigateAgentLink: (href: string) => agentBinding.navigate(href),
          async reserveAgentOutput(): Promise<Reply<EditorOutputReservation>> {
            const reserved = agentBinding.reserveOutput()
            if (!reserved.ok) return reserved
            const lock: EditorOutputReservation = {
              release() {
                if (!outputLocks.delete(lock)) return
                updateInert()
                reserved.value.release()
              },
            }
            outputLocks.add(lock)
            updateInert()
            return { ok: true, value: lock }
          },
        }
      : {}),
    save: bridge.save,
    focus: () => window.focus(),
    dispose: () => {
      for (const lock of [...outputLocks]) lock.release()
      agentBinding?.dispose()
      stopLang()
      root.unmount()
      stopFocusGuard()
      frame.destroy()
      bridge.dispose()
    },
  }
}
