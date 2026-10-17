// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  advertisedTool,
  guideTool,
  opGroupTopics,
  opNamesArray,
  readGuide,
  toolTopic,
  type OpCatalogBody,
} from '../src/op-catalog'

const catalog: OpCatalogBody = {
  domain: 'design',
  groups: [
    { name: 'shapes', summary: 'add and fill shapes', ops: ['addShape', 'setFill'] },
    { name: 'pages', summary: 'pages', ops: ['addPage'] },
  ],
  ops: [
    {
      op: 'addShape',
      group: 'shapes',
      signature: '{kind, x?}',
      note: 'Insert a shape.',
      schema: {
        type: 'object',
        properties: {
          op: { const: 'addShape' },
          kind: { type: 'string', enum: ['rect', 'oval'], description: 'the shape' },
          x: { type: 'number', minimum: 0 },
        },
        required: ['op', 'kind'],
        additionalProperties: false,
      },
      examples: ['{"op":"addShape","kind":"oval"}'],
    },
    { op: 'setFill', group: 'shapes', signature: '{id, fill}', schema: { type: 'object' } },
    { op: 'addPage', group: 'pages', signature: '{}', available: false, reason: 'not here' },
  ],
}

describe('guides read on demand', () => {
  const topics = opGroupTopics(catalog, { pages: ['Pages are 0-based.'] })

  it('guide answers a topic, refuses an unknown topic with the list and a did-you-mean', () => {
    const tool = guideTool(topics)
    expect(tool.name).toBe('guide')
    expect(tool.description).toContain('shapes (add and fill shapes); pages (pages)')
    expect(tool.inputSchema).toEqual({
      type: 'object',
      properties: { topic: { enum: ['shapes', 'pages'] } },
      required: ['topic'],
    })
    const shapes = readGuide(topics, { topic: 'shapes' })
    expect(shapes.isError).toBeUndefined()
    expect(shapes.output).toContain('addShape: Insert a shape.')
    // descriptions stay, limits and the op literal go
    expect(shapes.output).toContain(
      '  fields {"kind":{"enum":["rect","oval"],"description":"the shape"},"x":{"type":"number"}} required kind',
    )
    expect(shapes.output).toContain('  e.g. {"op":"addShape","kind":"oval"}')
    expect(readGuide(topics, { topic: 'pages' }).output).toBe('Pages are 0-based.')
    expect(readGuide(topics, { topic: 'shapse' })).toEqual({
      output: 'Unknown topic "shapse" (did you mean "shapes"?). Topics: shapes, pages.',
      isError: true,
    })
    expect(readGuide(topics, {}).isError).toBe(true)
  })

  it('ops are advertised by name and their fields are in the guide', () => {
    expect(opNamesArray(catalog)).toEqual({
      type: 'array',
      items: {
        type: 'object',
        properties: { op: { enum: ['addShape', 'setFill'] } },
        required: ['op'],
      },
    })
  })

  it('a guided tool is advertised with its first sentence and a compact schema', () => {
    const tool = {
      name: 'set_page',
      description: 'Change the page. Margins are in twips.\nMore rules.',
      inputSchema: {
        type: 'object',
        properties: {
          margin: { type: 'number', description: 'twips', minimum: 0 },
          paper: { type: 'object', properties: { w: { type: 'number', description: 'mm' } } },
        },
        required: ['margin'],
      },
    }
    expect(advertisedTool(tool, 'page')).toEqual({
      name: 'set_page',
      description: 'Change the page. Fields and rules: guide page.',
      inputSchema: {
        type: 'object',
        properties: {
          margin: { type: 'number' },
          paper: { type: 'object' },
        },
        required: ['margin'],
      },
    })
    const text = toolTopic('page', 'page setup', [tool], ['Read first.']).text()
    expect(text).toBe(
      [
        'Read first.',
        'set_page: Change the page. Margins are in twips.\nMore rules.',
        '  input {"type":"object","properties":{"margin":{"type":"number","description":"twips"},"paper":{"type":"object","properties":{"w":{"type":"number","description":"mm"}}}},"required":["margin"]}',
      ].join('\n'),
    )
  })
})
