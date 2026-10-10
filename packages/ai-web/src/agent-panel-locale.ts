// SPDX-License-Identifier: Apache-2.0
import { normalizeLang, type Lang } from '@gladoffice/i18n'
import { agentPanelEnglish, type AgentPanelStrings } from './agent-panel-strings'
import { agentPanelQueueEnglish, type AgentPanelQueueStrings } from './agent-panel-queue-strings'

export interface AgentPanelLocaleSnapshot {
  lang: Lang
  strings: AgentPanelStrings
  queueStrings: AgentPanelQueueStrings
}
export type AgentPanelQueueLocaleLoader = (
  lang: Exclude<Lang, 'en'>,
) => Promise<AgentPanelQueueStrings>
export type AgentPanelLocaleLoader = (lang: Exclude<Lang, 'en'>) => Promise<AgentPanelStrings>

/** Only trusted bundled dictionaries load here; document/model content cannot choose a URL. */
export const loadAgentPanelStrings: AgentPanelLocaleLoader = async (lang) => {
  const dictionary = (await import(`./agent-panel-locales/${lang}.ts`)) as {
    default: AgentPanelStrings
  }
  return dictionary.default
}

export const loadAgentPanelQueueStrings: AgentPanelQueueLocaleLoader = async (lang) => {
  const dictionary = (await import(`./agent-panel-queue-locales/${lang}.ts`)) as {
    default: AgentPanelQueueStrings
  }
  return dictionary.default
}

/** The caller publishes lang and strings together; a failed load leaves its last view intact. */
export function createAgentPanelLocale(
  load: AgentPanelLocaleLoader = loadAgentPanelStrings,
  loadQueue: AgentPanelQueueLocaleLoader = loadAgentPanelQueueStrings,
) {
  let snapshot: AgentPanelLocaleSnapshot = {
    lang: 'en',
    strings: agentPanelEnglish,
    queueStrings: agentPanelQueueEnglish,
  }
  let request = 0
  const listeners = new Set<(snapshot: AgentPanelLocaleSnapshot) => void>()
  return {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (snapshot: AgentPanelLocaleSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => {
        listeners.delete(listener)
      }
    },
    async changeLanguage(raw: string): Promise<boolean> {
      const ownRequest = ++request
      const lang = normalizeLang(raw)
      try {
        const [strings, queueStrings] =
          lang === 'en'
            ? [agentPanelEnglish, agentPanelQueueEnglish]
            : await Promise.all([load(lang), loadQueue(lang)])
        if (ownRequest !== request) return false
        snapshot = { lang, strings, queueStrings }
        for (const listener of listeners) listener(snapshot)
        return true
      } catch {
        return false
      }
    },
    dispose() {
      request++
      listeners.clear()
    },
  }
}
