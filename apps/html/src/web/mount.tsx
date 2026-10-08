// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import type { HtmlApi } from '../shared/ipc'
import App from '../renderer/App'
import { LocaleProvider } from '../renderer/i18n/locale'
import { applyAiPanelPrefs, installScreenTips } from '@gladoffice/ui'
import { applyBrowserPreferences } from '../../../docs/src/web/shared'
import { createTextBridge } from '../../../docs/src/web/text-bridge'
import { setBrowserPreview } from './preview'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/find-panel.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/ai-scope-quote.css'
import '@gladoffice/ui/image-dialogs.css'
import '../renderer/styles.css'
import '../../../docs/src/web/browser.css'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  const bridge = createTextBridge(context, 'html')
  const previous = window.htmlApi
  window.htmlApi = bridge.api as unknown as HtmlApi
  setBrowserPreview(() => ({ html: bridge.getPreview(), version: bridge.getPreviewVersion() }))
  document.documentElement.dataset.gladofficeWeb = 'true'
  const lang = await applyBrowserPreferences(bridge.common)
  applyAiPanelPrefs(await bridge.common.getAiPanelPrefs())
  const removeScreenTips = installScreenTips()
  const root = createRoot(container)
  // Render the first tree synchronously. TipTap's useEditor destroys an editor
  // whose component has not mounted 1 ms after creation; a time-sliced first
  // render can outlast that and leave the app holding a destroyed editor.
  flushSync(() => {
    root.render(
      <LocaleProvider initial={lang}>
        <App />
      </LocaleProvider>,
    )
  })
  context.onTitle(bridge.session.name)
  return {
    save: bridge.handle.save,
    focus() {
      container.querySelector<HTMLElement>('.cm-content')?.focus()
    },
    dispose() {
      removeScreenTips()
      root.unmount()
      bridge.handle.dispose()
      window.htmlApi = previous
      setBrowserPreview(undefined)
      delete document.documentElement.dataset.gladofficeWeb
    },
  }
}
