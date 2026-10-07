// SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import type { UiTheme } from '../shared/ipc'
import App from '../renderer/App'
import { LocaleProvider } from '../renderer/i18n/locale'
import { createPdfBridge } from './bridge'
import { applyAiPanelPrefs, installScreenTips } from '@gladoffice/ui'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/markdown.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/ai-scope-quote.css'
import '../renderer/styles.css'
import './styles.css'

/** Called only inside the shell's dedicated same-origin editor iframe. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  const bridge = await createPdfBridge(context)
  window.pdfApi = bridge.api
  document.documentElement.lang = 'en'
  const applyTheme = (theme: UiTheme) => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
  }
  applyTheme(await bridge.api.getTheme())
  const stopTheme = bridge.api.onThemeChanged(applyTheme)
  applyAiPanelPrefs(await bridge.api.getAiPanelPrefs())
  const stopScreenTips = installScreenTips()
  container.classList.add('gladoffice-pdf-root')
  const notice = document.createElement('details')
  notice.className = 'gladoffice-pdf-capabilities'
  const summary = document.createElement('summary')
  summary.textContent = 'Browser PDF tools and limits'
  const text = document.createElement('p')
  text.textContent =
    'View, search, annotate, sign, fill forms, insert searchable Latin text, insert images, and rearrange pages locally. Rewriting existing text/images, permanent redaction, OCR, and conversion to Office formats are unavailable. Unsupported saves fail without changing the file. Encrypted PDFs are read-only.'
  notice.append(summary, text)
  const content = document.createElement('div')
  content.className = 'gladoffice-pdf-content'
  container.append(notice, content)
  const root = createRoot(content)
  root.render(createElement(LocaleProvider, { initial: 'en', children: createElement(App) }))
  context.onTitle(context.file?.name ?? 'Untitled.pdf')
  return {
    save: () => bridge.serialize(),
    focus: () => content.querySelector<HTMLElement>('.pdf-scroll')?.focus(),
    dispose() {
      root.unmount()
      stopScreenTips()
      stopTheme()
      bridge.dispose()
      container.replaceChildren()
      container.classList.remove('gladoffice-pdf-root')
    },
  }
}
