// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The SmartArt layout gallery and node panel Slides and Docs share (docs/spec/smartart.md).
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { DIAGRAM_LAYOUTS, type DiagramAction } from '@gladoffice/diagram-core'
import DiagramLayoutGallery from '../src/svelte/DiagramLayoutGallery.svelte'
import DiagramNodePanel from '../src/svelte/DiagramNodePanel.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

it('the layout gallery draws every layout and picks one', () => {
  const picked: string[] = []
  host = mount(DiagramLayoutGallery, {
    target: document.body,
    props: { label: (s: string) => s, commandPrefix: 'x', onpick: (l: string) => picked.push(l) },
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
  expect(document.querySelector('[data-a="picture"]')).toBeNull()
  by('addChild').click()
  expect(sent).toEqual(['addChild'])
})
