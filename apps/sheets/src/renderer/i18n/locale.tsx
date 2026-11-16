// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createSubscriber } from 'svelte/reactivity'
import { htmlDir, htmlLang, type Lang, type Params } from '@gladoffice/i18n'
import { translateSheets as translate, type StringKey } from './strings'

export type { StringKey }
type TFunc = (key: StringKey, params?: Params) => string

// mirror for non-React modules (edit-journal, lazy-plan, AI tools …);
// set before first render and on every language switch
let moduleLang: Lang = 'zh'
let languageChanged = () => {}
const subscribeLanguage = createSubscriber((update) => {
  languageChanged = update
  return () => {
    languageChanged = () => {}
  }
})
export const getLang = (): Lang => {
  subscribeLanguage()
  return moduleLang
}
export const setModuleLang = (lang: Lang): void => {
  moduleLang = lang
  languageChanged()
}
/** module-level translator — components should prefer useI18n().t so they re-render on switch */
export const t: TFunc = (key, params) => translate(moduleLang, key, params)

const LocaleContext = createContext<Lang>('zh')

export function LocaleProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initial)
  useEffect(
    () =>
      window.desktopApi.onLanguageChanged((next) => {
        setModuleLang(next)
        document.documentElement.lang = htmlLang(next)
        document.documentElement.dir = htmlDir(next)
        setLang(next)
      }),
    [],
  )
  return <LocaleContext.Provider value={lang}>{children}</LocaleContext.Provider>
}

interface I18n {
  lang: Lang
  t: TFunc
  /** BCP-47 locale for date/number formatting */
  dateLocale: string
}

export function useI18n(): I18n {
  const lang = useContext(LocaleContext)
  return {
    lang,
    t: (key, params) => translate(lang, key, params),
    dateLocale: htmlLang(lang),
  }
}
