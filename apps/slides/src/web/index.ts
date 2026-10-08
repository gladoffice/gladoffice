// SPDX-License-Identifier: Apache-2.0
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
import { applyAiPanelPrefs, installScreenTips } from '@gladoffice/ui'
import { App } from '../renderer/App'
import { LocaleProvider, setModuleLang } from '../renderer/i18n/locale'
import { createSlidesBridge } from './bridge'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/screentip.css'
import '@gladoffice/ui/color-picker.css'
import '@gladoffice/ui/dropdown.css'
import '@gladoffice/ui/ribbon-collapse.css'
import '@gladoffice/ui/markdown.css'
import '@gladoffice/ui/ai-panel-prefs.css'
import '@gladoffice/ui/ai-scope-quote.css'
import '../renderer/styles.css'
import '../../../docs/src/renderer/fonts/fonts.css'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  container.id = 'root'
  container.textContent = 'Opening presentation…'
  const lang = isLang(context.lang) ? context.lang : 'en'
  setModuleLang(lang)
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
  installScreenTips()
  const bridge = await createSlidesBridge(context)
  const theme = await context.platform.settings.get('theme', 'system')
  if (theme !== 'system') document.documentElement.setAttribute('data-theme', theme)
  applyAiPanelPrefs(await window.slidesApi.getAiPanelPrefs())
  const root = createRoot(container)
  root.render(
    React.createElement(LocaleProvider, { initial: lang, children: React.createElement(App) }),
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
