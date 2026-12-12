// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-rpc.md, Images in tool results
import { describe, expect, it } from 'vitest'
import {
  AgentLoop,
  IMAGE_DROPPED_NOTE,
  MAX_HISTORY_IMAGES,
  MAX_TOOL_IMAGES,
  MAX_TOOL_IMAGE_BASE64,
  boundToolImages,
  type AgentImage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentTransport,
  type ToolExecution,
} from '../src'

function recordingTransport(script: Array<(cb: AgentStreamCallbacks) => void>): AgentTransport & {
  requests: AgentStreamRequest[]
} {
  let turn = 0
  const requests: AgentStreamRequest[] = []
  return {
    requests,
    stream(request, cb) {
      requests.push(structuredClone(request))
      const step = script[turn++]
      queueMicrotask(() => (step ? step(cb) : cb.onDone()))
      return { cancel: () => queueMicrotask(() => cb.onDone()) }
    },
  }
}
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}
const png = (fill = 'A', length = 8): AgentImage => ({
  base64: fill.repeat(length),
  mime: 'image/png',
})
const skillReturning = (execute: () => ToolExecution): AgentSkill => ({
  id: 'test',
  systemPrompt: 'Editor rules.',
  tools: [{ name: 'render', description: 'r', inputSchema: { type: 'object' } }],
  buildContext: () => '',
  executeTool: execute,
})
const renderTurns = (count: number) => [
  ...Array.from({ length: count }, (_, i) => (cb: AgentStreamCallbacks) => {
    cb.onToolCall({ id: `t${i}`, name: 'render', input: {} })
    cb.onDone()
  }),
  (cb: AgentStreamCallbacks) => {
    cb.onDelta('Seen.')
    cb.onDone()
  },
]

describe('tool result images', () => {
  it('a tool result carries its images to the next request', async () => {
    const transport = recordingTransport(renderTurns(1))
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => ({ output: 'page 1', summary: 'Rendered', images: [png()] })),
    })
    loop.run('look at it')
    await flush()
    const tool = transport.requests[1]!.messages.at(-1)!
    expect(tool.role).toBe('tool')
    expect(tool.role === 'tool' && tool.results[0]).toMatchObject({
      output: 'page 1',
      images: [{ base64: 'AAAAAAAA', mime: 'image/png' }],
    })
  })

  it('tool images are bounded: unknown formats, bad base64 and oversize images are left out', () => {
    const many = Array.from({ length: MAX_TOOL_IMAGES + 2 }, () => png())
    expect(boundToolImages(many).images).toHaveLength(MAX_TOOL_IMAGES)
    expect(boundToolImages(many).omitted).toBe(2)
    const { images, omitted } = boundToolImages([
      { base64: 'AAAA', mime: 'image/svg+xml' },
      { base64: 'AA<>', mime: 'image/png' },
      { base64: 'AAA', mime: 'image/png' },
      { base64: 'A'.repeat(MAX_TOOL_IMAGE_BASE64 + 4), mime: 'image/png' },
      { base64: 'QUJD', mime: 'image/webp' },
      'not an image',
    ])
    expect(images).toEqual([{ base64: 'QUJD', mime: 'image/webp' }])
    expect(omitted).toBe(5)
    expect(boundToolImages(undefined)).toEqual({ images: [], omitted: 0 })
  })

  it('the model is told when images of a result were left out', async () => {
    const transport = recordingTransport(renderTurns(1))
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => ({
        output: 'page 1',
        summary: 'Rendered',
        images: [{ base64: 'AAAA', mime: 'image/gif' }],
      })),
    })
    loop.run('look')
    await flush()
    const tool = transport.requests[1]!.messages.at(-1)!
    expect(tool.role === 'tool' && tool.results[0]!.images).toBeUndefined()
    expect(tool.role === 'tool' && tool.results[0]!.output).toMatch(/1 image\(s\) left out/)
  })

  it('the conversation keeps the 2 newest tool pictures', async () => {
    // a render loop resends a few pictures, not megabytes (docs/spec/agent-rpc.md, History)
    expect(MAX_HISTORY_IMAGES).toBe(2)
    const turns = MAX_HISTORY_IMAGES + 2
    const transport = recordingTransport(renderTurns(turns))
    let n = 0
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => ({
        output: `render ${n}`,
        summary: 'Rendered',
        images: [png(String.fromCharCode(65 + n++))],
      })),
    })
    loop.run('look again and again')
    await flush()
    const tools = loop.messages.filter((m) => m.role === 'tool')
    expect(tools).toHaveLength(turns)
    const kept = tools.filter((m) => m.role === 'tool' && m.results[0]!.images?.length)
    expect(kept).toHaveLength(MAX_HISTORY_IMAGES)
    // the oldest two lost their pictures and say so
    for (const m of tools.slice(0, 2))
      expect(m.role === 'tool' && m.results[0]!.output).toContain(IMAGE_DROPPED_NOTE)
    const last = tools.at(-1)!
    expect(last.role === 'tool' && last.results[0]!.images?.[0]!.base64).toBe(
      String.fromCharCode(65 + turns - 1).repeat(8),
    )
  })

  it('the newest tool result keeps all its pictures, more than the history keeps', async () => {
    // a render of four printed pages (e2e/web/agent-render.spec.ts): the model sees all four,
    // and the older pictures leave the conversation
    const transport = recordingTransport(renderTurns(2))
    let n = 0
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => {
        const fill = String.fromCharCode(65 + n++)
        const images = Array.from({ length: MAX_TOOL_IMAGES }, () => png(fill))
        return { output: `render ${fill}`, summary: 'Rendered', images }
      }),
    })
    loop.run('look at every page')
    await flush()
    const [first, second] = transport.requests.slice(1).map((request) => request.messages)
    const images = (messages: typeof first) =>
      messages!.flatMap((m) => (m.role === 'tool' ? m.results.flatMap((r) => r.images ?? []) : []))
    expect(images(first)).toHaveLength(MAX_TOOL_IMAGES)
    expect(images(second).map((image) => image.base64[0])).toEqual(
      Array.from({ length: MAX_TOOL_IMAGES }, () => 'B'),
    )
  })

  it('of two renders in one turn, the later one is the newest', async () => {
    // one page, then four pages in the same turn: the four reach the model
    const transport = recordingTransport([
      (cb) => {
        cb.onToolCall({ id: 'one', name: 'render', input: { pages: 1 } })
        cb.onToolCall({ id: 'four', name: 'render', input: { pages: 4 } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Seen.')
        cb.onDone()
      },
    ])
    const loop = new AgentLoop({
      transport,
      skill: {
        ...skillReturning(() => ({ output: '', summary: '' })),
        executeTool: (call) => {
          const pages = Number(call.input.pages)
          const images = Array.from({ length: pages }, () => png())
          return { output: `${pages} pages`, summary: 'Rendered', images }
        },
      },
    })
    loop.run('look at both')
    await flush()
    const tool = transport.requests[1]!.messages.at(-1)!
    expect(tool.role === 'tool' && tool.results.map((r) => r.images?.length ?? 0)).toEqual([0, 4])
  })

  it('real-size render pictures do not fill the compaction budget', async () => {
    // two 400 KB pictures: over the default 256 KB budget by base64 length, but each
    // counts for its token cost, so none is squashed out of the run
    const turns = MAX_HISTORY_IMAGES
    const transport = recordingTransport(renderTurns(turns))
    let n = 0
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => ({
        output: `render ${n}`,
        summary: 'Rendered',
        images: [png(String.fromCharCode(65 + n++), 400 * 1024)],
      })),
    })
    loop.run('look twice')
    await flush()
    const tools = loop.messages.filter((m) => m.role === 'tool')
    expect(tools).toHaveLength(turns)
    for (const m of tools) expect(m.role === 'tool' && m.results[0]!.images).toHaveLength(1)
  })

  it('the compaction summary request carries no tool images', async () => {
    const big = 'A'.repeat(64 * 1024)
    const reply = (text: string) => (cb: AgentStreamCallbacks) => {
      cb.onDelta(text)
      cb.onDone()
    }
    // run 1 renders; run 2 answers; run 3 first folds run 1 into a summary
    const transport = recordingTransport([
      ...renderTurns(1),
      reply('ok'),
      reply('summary'),
      reply('ok'),
    ])
    const loop = new AgentLoop({
      transport,
      skill: skillReturning(() => ({
        output: 'page',
        summary: 'Rendered',
        images: [{ base64: big, mime: 'image/png' }],
      })),
      compaction: { maxBytes: 4 * 1024, keepRecentBytes: 1 },
    })
    for (const instruction of ['look', 'second', 'third']) {
      loop.run(instruction)
      await flush()
    }
    const summary = transport.requests[3]!
    expect(JSON.stringify(summary.messages)).toContain('Compress the conversation')
    expect(JSON.stringify(summary.messages)).not.toContain(big.slice(0, 1024))
  })
})
