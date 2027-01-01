// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The SmartArt layout gallery and node panel Slides and Docs share (docs/spec/smartart.md).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { DIAGRAM_LAYOUTS, type DiagramAction } from '@gladoffice/diagram-core'
import DiagramLayoutGallery from '../src/svelte/DiagramLayoutGallery.svelte'
import DiagramMermaid from '../src/svelte/DiagramMermaid.svelte'
import DiagramNodePanel from '../src/svelte/DiagramNodePanel.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

it("the layout gallery's buttons do not take the browser's own look where the app has no reset", () => {
  const source = readFileSync(
    resolve(__dirname, '../src/svelte/DiagramLayoutGallery.svelte'),
    'utf8',
  )
  const rule = /\.diagram-layout \{[^}]*\}/.exec(source)![0]
  expect(rule).toContain('border: 0;')
  expect(rule).toContain('background: none;')
})

it('the layout gallery draws every layout and picks one', () => {
  const picked: string[] = []
  host = mount(DiagramLayoutGallery, {
    target: document.body,
    props: {
      layouts: DIAGRAM_LAYOUTS,
      label: (s: string) => s,
      commandPrefix: 'x',
      onpick: (l: string) => picked.push(l),
    },
  })
  flushSync()
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-smartart]')]
  expect(buttons.map((b) => b.dataset.smartart)).toEqual([...DIAGRAM_LAYOUTS])
  expect(buttons.every((b) => b.querySelector('svg')!.children.length > 0)).toBe(true)
  buttons[2]!.click()
  expect(picked).toEqual(['basic-process'])
})

it('the node panel enables what diagram-core can apply and sends the action', () => {
  const sent: DiagramAction[] = []
  const button = createRawSnippet(
    (b: () => { action: string; disabled: boolean; run: () => void }) => ({
      render: () => `<button data-a="${b().action}"${b().disabled ? ' disabled' : ''}></button>`,
      setup: (el) => el.addEventListener('click', () => b().run()),
    }),
  )
  host = mount(DiagramNodePanel, {
    target: document.body,
    props: {
      diagram: {
        layout: 'org-chart',
        nodes: [
          { id: 'n1', text: 'Lead', level: 0 },
          { id: 'n2', text: 'Ana', level: 1 },
        ],
      },
      nodeId: 'n1',
      label: (s: string) => s,
      onaction: (a: DiagramAction) => sent.push(a),
      button,
    },
  })
  flushSync()
  const by = (a: string) => document.querySelector<HTMLButtonElement>(`[data-a="${a}"]`)!
  expect(by('promote').disabled).toBe(true)
  // only a mind map and a flowchart have branches to collapse
  expect(by('collapse')).toBeNull()
  expect(document.querySelector('[data-a="picture"]')).toBeNull()
  by('addChild').click()
  expect(sent).toEqual(['addChild'])
})

it('the arrows of a node point the way its branch runs', () => {
  const icons: Record<string, unknown> = {}
  const button = createRawSnippet((b: () => { action: string; icon: unknown }) => {
    icons[b().action] = b().icon
    return { render: () => '<i></i>' }
  })
  const demote = (texts: string[], nodeId: string) => {
    host = mount(DiagramNodePanel, {
      target: document.body,
      props: {
        diagram: {
          layout: 'mind-map' as const,
          nodes: texts.map((text, i) => ({ id: `n${i + 1}`, text, level: i ? 1 : 0 })),
        },
        nodeId,
        label: (s: string) => s,
        onaction: () => {},
        button,
      },
    })
    flushSync()
    unmount(host)
    return icons.demote
  }
  const latin = ['Plan', 'A', 'B']
  const arabic = ['الخطة', 'أ', 'ب']
  // the two main branches stand at the two sides of the root
  const [right, left] = [demote(latin, 'n2'), demote(latin, 'n3')]
  expect(left).not.toBe(right)
  expect([demote(arabic, 'n2'), demote(arabic, 'n3')]).toEqual([left, right])
  host = undefined
})

it('the outline is copied as Mermaid text, and what a pasted one loses is listed', async () => {
  const write = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText: write } })
  const props = (text: string) => ({
    layout: 'mind-map' as const,
    text,
    valid: true,
    label: (s: string) => s,
  })
  host = mount(DiagramMermaid, { target: document.body, props: props('Root\n  A') })
  flushSync()
  expect(document.querySelector('[data-mermaid-left]')).toBeNull()
  const button = document.querySelector<HTMLButtonElement>('[data-command="diagram.copyMermaid"]')!
  button.click()
  await vi.waitFor(() => expect(button.textContent).toBe('Copied'))
  expect(write).toHaveBeenCalledWith('mindmap\n  n1["Root"]\n    n2["A"]')
  await unmount(host)
  host = mount(DiagramMermaid, {
    target: document.body,
    props: props('flowchart TD\nA --> B\nclick A call()'),
  })
  flushSync()
  expect(document.querySelector('[data-mermaid-left]')!.textContent).toBe('click A call()')
  vi.unstubAllGlobals()
})

it('a flowchart step has a kind and its outline a button', async () => {
  let outlines = 0
  const button = createRawSnippet((b: () => { action: string; run: () => void }) => ({
    render: () => `<button data-a="${b().action}"></button>`,
    setup: (el) => el.addEventListener('click', () => b().run()),
  }))
  const props = (layout: 'flowchart-down' | 'org-chart') => ({
    diagram: { layout, nodes: [{ id: 'n1', text: 'Good?', level: 0, kind: 'decision' as const }] },
    nodeId: 'n1',
    label: (s: string) => s,
    onaction: () => {},
    onoutline: () => outlines++,
    button,
  })
  host = mount(DiagramNodePanel, { target: document.body, props: props('flowchart-down') })
  flushSync()
  expect(document.querySelector('[data-smartart-kind]')!.textContent).toContain('Decision')
  document.querySelector<HTMLButtonElement>('[data-a="outline"]')!.click()
  expect(outlines).toBe(1)
  await unmount(host)
  host = mount(DiagramNodePanel, { target: document.body, props: props('org-chart') })
  flushSync()
  expect(document.querySelector('[data-smartart-kind], [data-a="outline"]')).toBeNull()
})
