// SPDX-License-Identifier: Apache-2.0
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import type { MarkdownApi } from '../shared/ipc'
import App from '../renderer/App'
import { LocaleProvider } from '../renderer/i18n/locale'
import { applyAiPanelPrefs, installScreenTips } from '@genoffice/ui'
import { applyBrowserPreferences } from '../../../docs/src/web/shared'
import { createTextBridge } from '../../../docs/src/web/text-bridge'
import '@genoffice/ui/tokens.css'
import '@genoffice/ui/screentip.css'
import '@genoffice/ui/dropdown.css'
import '@genoffice/ui/find-panel.css'
import '@genoffice/ui/ribbon-collapse.css'
import '@genoffice/ui/markdown.css'
import '@genoffice/ui/ai-panel-prefs.css'
import '@genoffice/ui/ai-scope-quote.css'
import '@genoffice/ui/image-viewer.css'
import 'katex/dist/katex.min.css'
import '../renderer/styles.css'
import '../../../docs/src/web/browser.css'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  const bridge = createTextBridge(context, 'markdown')
  const previous = window.markdownApi
  window.markdownApi = bridge.api as unknown as MarkdownApi
  document.documentElement.dataset.gladofficeWeb = 'true'
  const lang = await applyBrowserPreferences(bridge.common)
  applyAiPanelPrefs(await bridge.common.getAiPanelPrefs())
  const removeScreenTips = installScreenTips()
  const root = createRoot(container)
  root.render(
    <LocaleProvider initial={lang}>
      <App />
    </LocaleProvider>,
  )
  context.onTitle(bridge.session.name)
  return {
    save: bridge.handle.save,
    focus() {
      container.querySelector<HTMLElement>('.tiptap')?.focus()
    },
    dispose() {
      removeScreenTips()
      root.unmount()
      bridge.handle.dispose()
      window.markdownApi = previous
      delete document.documentElement.dataset.gladofficeWeb
    },
  }
}
