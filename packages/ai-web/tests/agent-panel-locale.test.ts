// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { agentPanelEnglish, type AgentPanelStrings } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'
import { createAgentPanelLocale } from '../src/agent-panel-locale'

const synthetic = Object.fromEntries(
  Object.entries(agentPanelEnglish).map(([key, value]) => [key, `Updated ${value}`]),
) as AgentPanelStrings
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

it('the panel English key set has stable name and count placeholders', () => {
  expect(Object.keys(agentPanelEnglish)).toHaveLength(125)
  expect(agentPanelEnglish.changeCount).toBe('Changes: {count}')
  const placeholders = new Set(
    Object.values(agentPanelEnglish).flatMap((value) => value.match(/\{\w+\}/g) ?? []),
  )
  expect([...placeholders].sort()).toEqual([
    '{count}',
    '{done}',
    '{failed}',
    '{list}',
    '{minutes}',
    '{name}',
    '{seconds}',
    '{total}',
  ])
})

it('locale loading keeps the prior dictionary until one atomic language switch', async () => {
  const delayed = deferred<AgentPanelStrings>()
  const loader = vi.fn(() => delayed.promise)
  const locale = createAgentPanelLocale(loader, async () => agentPanelQueueEnglish)
  const seen: string[] = []
  locale.subscribe((snapshot) => seen.push(`${snapshot.lang}:${snapshot.strings.title}`))
  const change = locale.changeLanguage('ar')
  expect(locale.snapshot).toEqual({
    lang: 'en',
    strings: agentPanelEnglish,
    queueStrings: agentPanelQueueEnglish,
  })
  delayed.resolve(synthetic)
  expect(await change).toBe(true)
  expect(locale.snapshot).toEqual({
    lang: 'ar',
    strings: synthetic,
    queueStrings: agentPanelQueueEnglish,
  })
  expect(seen).toEqual(['en:AI assistant', 'ar:Updated AI assistant'])
})

it('a failed locale load keeps the prior language without mixing strings', async () => {
  const locale = createAgentPanelLocale(async () => {
    throw new Error('unavailable')
  })
  expect(await locale.changeLanguage('he')).toBe(false)
  expect(locale.snapshot).toEqual({
    lang: 'en',
    strings: agentPanelEnglish,
    queueStrings: agentPanelQueueEnglish,
  })
})

it('a slower old locale cannot replace a newer selection', async () => {
  const old = deferred<AgentPanelStrings>()
  const locale = createAgentPanelLocale((lang) =>
    lang === 'ar' ? old.promise : Promise.resolve(synthetic),
  )
  const stale = locale.changeLanguage('ar')
  expect(await locale.changeLanguage('he')).toBe(true)
  old.resolve(agentPanelEnglish)
  expect(await stale).toBe(false)
  expect(locale.snapshot.lang).toBe('he')
})

it('returning to English cancels an in-flight locale load without fetching English', async () => {
  const old = deferred<AgentPanelStrings>()
  const loader = vi.fn(() => old.promise)
  const locale = createAgentPanelLocale(loader, async () => agentPanelQueueEnglish)
  const pending = locale.changeLanguage('ar')
  expect(await locale.changeLanguage('en')).toBe(true)
  old.resolve(synthetic)
  expect(await pending).toBe(false)
  expect(locale.snapshot.lang).toBe('en')
  expect(loader).toHaveBeenCalledTimes(1)
})
