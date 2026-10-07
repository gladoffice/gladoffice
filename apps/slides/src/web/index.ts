// SPDX-License-Identifier: Apache-2.0
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { applyAiPanelPrefs, installScreenTips } from '@genoffice/ui'
import { App } from '../renderer/App'
import { LocaleProvider, setModuleLang } from '../renderer/i18n/locale'
import { createSlidesBridge } from './bridge'
import '@genoffice/ui/tokens.css'
import '@genoffice/ui/screentip.css'
import '@genoffice/ui/color-picker.css'
import '@genoffice/ui/dropdown.css'
import '@genoffice/ui/ribbon-collapse.css'
import '@genoffice/ui/markdown.css'
import '@genoffice/ui/ai-panel-prefs.css'
import '@genoffice/ui/ai-scope-quote.css'
import '../renderer/styles.css'
import '../../../docs/src/renderer/fonts/fonts.css'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  container.id = 'root'
  container.textContent = 'Opening presentation…'
  setModuleLang('en')
  document.documentElement.lang = 'en'
  document.documentElement.dir = 'ltr'
  installScreenTips()
  const bridge = await createSlidesBridge(context)
  const theme = await context.platform.settings.get('theme', 'system')
  if (theme !== 'system') document.documentElement.setAttribute('data-theme', theme)
  applyAiPanelPrefs(await window.slidesApi.getAiPanelPrefs())
  const root = createRoot(container)
  root.render(
    React.createElement(LocaleProvider, { initial: 'en', children: React.createElement(App) }),
  )
  return {
    save: bridge.save,
    focus: () => window.focus(),
    dispose: () => {
      root.unmount()
      bridge.dispose()
    },
  }
}
