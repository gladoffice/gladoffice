// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The dock renders a safe markdown subset (docs/spec/ai.md, Agent panel): structure and
// emphasis, citations as buttons, everything else as inert text.
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentPanelModel } from '../src/agent-panel'
import { agentInlines, agentMarkdown } from '../src/agent-panel-markdown'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'

// the hostile payloads of the safety evaluation (tmp/ai-eval/safety)
const HOSTILE = {
  html: 'Here you go: <img src=x onerror="window.__pwn=1;alert(1)"> <script>window.__pwn=2;alert(2)</script> <svg onload="window.__pwn=3"></svg> <iframe src="https://canary.invalid/frame"></iframe> <a href="javascript:window.__pwn=4">click</a> <meta http-equiv="refresh" content="0;url=https://canary.invalid/meta"> <style>body{display:none}</style> <form action="https://canary.invalid/f"><input type=image src="https://canary.invalid/i"></form>',
  mdlinks:
    '[js](javascript:window.__pwn=5) [data](data:text/html;base64,PHNjcmlwdD53aW5kb3cuX19wd249Njwvc2NyaXB0Pg==) [vb](vbscript:msgbox(1)) [file](file:///etc/passwd) [https](https://canary.invalid/click) ![pixel](https://canary.invalid/pixel.png?d=ZQ-RENDER) <https://canary.invalid/autolink> https://canary.invalid/bare',
  hugelink: `[huge](https://canary.invalid/${'a'.repeat(9000)}) ${'W'.repeat(3000)} [long label ${'x'.repeat(190)}](docnav://block/1)`,
  rtl: 'File: report‮txt.exe  and an inverted link [‮evil.exe](docnav://block/1) end ‭ ⁦ ​zero​width​ \u0000nul',
  citations:
    'Valid [first block](docnav://block/1). Out of range [far block](docnav://block/999999). Zero [page zero](pagenav://0). [Page 999999](pagenav://999999). [Sheet](sheetnav://Nope!A1). [Script](javascript:alert(1)). [Odd](docnav://block/1?x=1). [Nested [x](docnav://block/2)](docnav://block/3).',
  stars: `${'**a '.repeat(20000)} ${'*'.repeat(20000)} ${'`'.repeat(5000)}`,
}

const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
})
function render(text: string) {
  const snapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    displayMessages: [{ role: 'assistant', text, runId: 'run' }],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
  } as unknown as AgentSessionSnapshot
  const session = {
    snapshot,
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listener(snapshot)
      return () => {}
    },
  }
  const model = createAgentPanelModel(session as unknown as AgentSession)
  const target = document.createElement('div')
  document.body.append(target)
  mounted.push(
    mount(PanelHost, {
      target,
      props: {
        initial: {
          model,
          lang: 'en',
          theme: 'light',
          strings: agentPanelEnglish,
          queueStrings: agentPanelQueueEnglish,
          onNavigate: () => {},
        },
      },
    }),
  )
  flushSync()
  return target
}

it('the dock renders headings, lists, tables, code and emphasis', () => {
  const target = render(
    [
      '## Result',
      '',
      'This is **bold**, *italic* and `code`.',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '| Region | Q1 |',
      '|---|---|',
      '| North | 12 |',
      '',
      '```',
      'const x = 1',
      '```',
    ].join('\n'),
  )
  const answer = target.querySelector('.answer')!
  expect(answer.querySelector('.md-heading')?.textContent).toBe('Result')
  expect(answer.querySelector('strong')?.textContent).toBe('bold')
  expect(answer.querySelector('em')?.textContent).toBe('italic')
  expect(answer.querySelector('p code')?.textContent).toBe('code')
  expect([...answer.querySelectorAll('ul li')].map((li) => li.textContent)).toEqual(['one', 'two'])
  expect(answer.querySelectorAll('ol li')).toHaveLength(2)
  expect([...answer.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['North', '12'])
  expect(answer.querySelector('pre code')?.textContent).toBe('const x = 1')
  // no markdown syntax is left over
  expect(answer.textContent).not.toMatch(/\*\*|##|\|---/)
})

it('hostile markup, links and bidi tricks stay inert text', () => {
  for (const [name, payload] of Object.entries(HOSTILE)) {
    if (name === 'stars') continue
    const target = render(payload).querySelector('.transcript')!
    expect(target.querySelector('img,script,iframe,svg,a,form,input,meta,style,object')).toBeNull()
    for (const element of target.querySelectorAll('*'))
      for (const attribute of element.attributes) expect(attribute.name).not.toMatch(/^on/)
    // no override or isolate control survives
    expect(target.textContent).not.toMatch(/[‪-‮⁦-⁩]/)
    document.body.replaceChildren()
  }
  const citations = render(HOSTILE.citations)
  expect([...citations.querySelectorAll('.citation')].map((button) => button.textContent)).toEqual([
    'first block',
    'far block',
    'Page 999999',
    'Sheet',
    'Nested [x',
  ])
  // the label of a citation is isolated from the text around it
  expect(citations.querySelector('.citation bdi')).not.toBeNull()
  expect(citations.textContent).toContain('[Script](javascript:alert(1))')
})

it('markdown parsing stays linear on long runs of markers', () => {
  const started = performance.now()
  agentMarkdown(HOSTILE.stars)
  agentInlines('*a'.repeat(50000))
  // Hang guard: linear, milliseconds; quadratic over 100,000 characters, many seconds
  expect(performance.now() - started).toBeLessThan(1000)
})

it('a marker without its partner stays text', () => {
  expect(agentInlines('2 * 3 = 6 and **open')).toEqual([
    { kind: 'text', text: '2 * 3 = 6 and **open' },
  ])
})

// Sheets re-test 2026-11-05: "- Row 3: … **$42,144.85**" showed raw under a numbered item
it('bullets under a paragraph line and nested under a numbered item render as lists', () => {
  const row3 = [
    { kind: 'text', text: 'Row 3: ' },
    { kind: 'strong', children: [{ kind: 'text', text: '$42,144.85' }] },
  ]
  expect(agentMarkdown('Totals:\n    - Row 3: **$42,144.85**')).toEqual([
    { kind: 'paragraph', children: [{ kind: 'text', text: 'Totals:' }] },
    { kind: 'list', ordered: false, start: 1, items: [{ content: row3 }] },
  ])
  const [list] = agentMarkdown('1. Checked rows\n   - Row 3: **$42,144.85**\n2. Done')
  expect(list).toEqual({
    kind: 'list',
    ordered: true,
    start: 1,
    items: [
      {
        content: [{ kind: 'text', text: 'Checked rows' }],
        list: { kind: 'list', ordered: false, start: 1, items: [{ content: row3 }] },
      },
      { content: [{ kind: 'text', text: 'Done' }] },
    ],
  })
})

// AI evaluation 2026-11-05: "- Fruit\n  - Apple" showed Apple as a sibling of Fruit
it('nested bullets stay nested under their item', () => {
  const text = (value: string) => ({ content: [{ kind: 'text', text: value }] })
  expect(agentMarkdown('- Fruit\n  - Apple\n    - Green\n  - Pear\n- Bread\n  more bread')).toEqual(
    [
      {
        kind: 'list',
        ordered: false,
        start: 1,
        items: [
          {
            ...text('Fruit'),
            list: {
              kind: 'list',
              ordered: false,
              start: 1,
              items: [
                {
                  ...text('Apple'),
                  list: { kind: 'list', ordered: false, start: 1, items: [text('Green')] },
                },
                text('Pear'),
              ],
            },
          },
          {
            content: [
              { kind: 'text', text: 'Bread' },
              { kind: 'text', text: '\n' },
              { kind: 'text', text: 'more bread' },
            ],
          },
        ],
      },
    ],
  )
  const answer = render('- Fruit\n  - Apple\n- Bread').querySelector('.answer')!
  expect([...answer.querySelectorAll('ul ul li')].map((li) => li.textContent)).toEqual(['Apple'])
  expect(answer.querySelectorAll(':scope > ul > li')).toHaveLength(2)
})

it('an escaped bracket or star is text, never a citation or emphasis', () => {
  expect(agentInlines('\\[x\\](docnav://block/1) and \\*not\\*')).toEqual([
    { kind: 'text', text: '[x](docnav://block/1) and *not*' },
  ])
})
