// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/ai-acp.md (Features that call a provider directly) and docs/spec/ai-copy-prompt.md
// (Hidden): with a local agent or copy prompt as the provider, the controls that call a
// provider themselves hide, as every AI control hides without a provider.
import { readdirSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { aiMakes, setAiMakes } from '@gladoffice/platform/ai-makes'
import { setAiAvailable, setAiDirect } from '../src/protocol'

const ROOT = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

describe('AI gate', () => {
  it('a local agent hides the controls that call a provider directly', () => {
    setAiAvailable(true)
    setAiDirect(false)
    expect(document.documentElement.dataset).toMatchObject({
      gladofficeAi: 'on',
      gladofficeAiDirect: 'off',
    })
    setAiDirect(true)
    expect(document.documentElement.dataset.gladofficeAiDirect).toBe('on')
    // the gate's rule
    expect(read('apps/web/src/ai-gate.css').replace(/\s+/g, ' ')).toContain(
      ":root[data-gladoffice-ai-direct='off'] .gladoffice-ai-direct { display: none !important; }",
    )
    // the shell tells every frame, at mount and on each change
    expect(read('apps/web/src/main.ts')).toContain(
      'ai.direct = !noEndpoint(configuration?.provider)',
    )
    expect(read('apps/web/src/lib/workspace/editor.ts')).toContain('aiDirect: ai.direct')
    expect(read('apps/web/src/App.svelte')).toContain('direct: ai.direct')
    // every control that calls the provider itself (the artboard's `askAi`) is marked
    for (const path of [
      'packages/artboard/src/components/toolbar/SlideReview.svelte',
      'packages/artboard/src/components/dialogs/ExportHtmlOptions.svelte',
    ])
      expect(read(path), path).toMatch(/class="gladoffice-ai gladoffice-ai-direct\b/)
    // the components that use `askAi` are those two (ExportDialog's control is in
    // ExportHtmlOptions): a new one must be marked and listed here
    const components = readdirSync(resolve(ROOT, 'packages/artboard/src'), { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.svelte'))
      .filter((file) => read(`packages/artboard/src/${file}`).includes('askAi'))
      .map((file) => file.split(sep).join('/'))
      .sort()
    expect(components).toEqual([
      'components/dialogs/ExportDialog.svelte',
      'components/toolbar/PageControls.svelte',
      'components/toolbar/SlideReview.svelte',
    ])
  })

  it('picture controls stay hidden until a provider makes pictures', () => {
    // docs/spec/generated-pictures.md, What the user does
    const root = document.documentElement
    delete root.dataset.gladofficeAiMakes
    setAiAvailable(true)
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = read('apps/web/src/ai-gate.css')
    const button = document.body.appendChild(document.createElement('button'))
    button.className = 'gladoffice-ai gladoffice-ai-pictures'
    const shown = () => getComputedStyle(button).display !== 'none'
    expect([shown(), aiMakes()]).toEqual([false, 'none'])
    setAiMakes('none')
    expect([shown(), aiMakes()]).toEqual([false, 'none'])
    for (const makes of ['pictures', 'fill'] as const) {
      setAiMakes(makes)
      expect([shown(), aiMakes()]).toEqual([true, makes])
    }
    // an outside AI at work, or no provider in use
    setAiAvailable(false)
    expect([shown(), aiMakes()]).toEqual([false, 'none'])
    style.remove()
    button.remove()
    // the shell tells every frame, at mount and on each change
    expect(read('apps/web/src/main.ts')).toContain('ai.makes = providerMakes(configuration)')
    expect(read('apps/web/src/lib/workspace/editor.ts')).toContain('aiMakes: ai.makes')
    expect(read('apps/web/src/App.svelte')).toContain('makes: ai.makes')
    expect(read('apps/web/src/App.svelte')).toContain(
      "setAiMakes(ai.available ? ai.makes : 'none')",
    )
    const runtime = read('apps/web/src/editor-runtime.ts')
    expect(runtime).toContain("setAiMakes(message.aiMakes ?? 'none')")
    expect(runtime).toContain("setAiMakes(data.makes ?? 'none')")
  })

  it('copy prompt keeps them and flags the frame', () => {
    // docs/spec/ai-copy-prompt.md (5): those controls copy a prompt through the dock
    setAiDirect(false, true)
    expect(document.documentElement.dataset.gladofficeAiDirect).toBe('prompt')
    setAiDirect(false)
    expect(document.documentElement.dataset.gladofficeAiDirect).toBe('off')
    expect(read('apps/web/src/main.ts')).toContain(
      "ai.prompt = configuration?.provider === 'prompt'",
    )
    expect(read('apps/web/src/lib/workspace/editor.ts')).toContain('aiPrompt: ai.prompt')
    expect(read('apps/web/src/App.svelte')).toContain('prompt: ai.prompt')
    expect(read('apps/web/src/editor-runtime.ts')).toContain(
      'setAiDirect(message.aiDirect !== false, message.aiPrompt === true)',
    )
    expect(read('apps/web/src/editor-runtime.ts')).toContain(
      'setAiDirect(data.direct !== false, data.prompt === true)',
    )
    // the artboard reads the flag at the click
    expect(read('packages/platform/src/ai-mode.ts')).toContain(
      "dataset.gladofficeAiDirect === 'prompt'",
    )
  })
})
