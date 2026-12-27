// SPDX-License-Identifier: Apache-2.0
// The Notebook viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import { parseNotebook } from '../src/nbformat'
import { notebookReader } from '../src/reader'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const notebook = parseNotebook(
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { language: 'python', name: 'python3' } },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: ['# Title\n', 'Some *text*'] },
      {
        cell_type: 'code',
        metadata: {},
        execution_count: 1,
        source: 'print("hi")\ndf',
        outputs: [
          { output_type: 'stream', name: 'stdout', text: 'hi\n' },
          {
            output_type: 'execute_result',
            execution_count: 1,
            metadata: {},
            data: { 'text/html': '<table><tr><td>a</td><td>1</td></tr></table>' },
          },
          { output_type: 'display_data', metadata: {}, data: { 'image/png': PNG } },
          {
            output_type: 'error',
            ename: 'ValueError',
            evalue: 'bad',
            traceback: ['\u001b[31mValueError\u001b[0m: bad'],
          },
        ],
      },
    ],
  }),
)

test('the reader describes the file and reads each part', async () => {
  const reader = notebookReader(notebook)
  expect(await reader.info()).toEqual({
    language: 'python',
    cells: 2,
    code: 1,
    markdown: 1,
    parts: ['cells'],
  })
  await expect(reader.read({ part: 'outputs', limit: 20_000 })).rejects.toThrow(/cells/)
})

test('cells read with their text outputs', async () => {
  const { data } = await notebookReader(notebook).read({ part: 'cells', limit: 20_000 })
  expect(data).toEqual([
    { n: 1, type: 'markdown', source: '# Title\nSome *text*' },
    {
      n: 2,
      type: 'code',
      execution: 1,
      source: 'print("hi")\ndf',
      outputs: ['hi\n', 'a\t1', '[picture: image/png]', 'ValueError: bad'],
    },
  ])
  expect(JSON.stringify(data)).not.toContain(PNG)
})

test('JSON output keeps array elements', async () => {
  const book = parseNotebook(
    JSON.stringify({
      nbformat: 4,
      cells: [
        {
          cell_type: 'code',
          source: '',
          outputs: [{ output_type: 'display_data', data: { 'application/json': [1, 2] } }],
        },
      ],
    }),
  )
  const { data } = await notebookReader(book).read({ part: 'cells', limit: 20000 })
  expect(data).toMatchObject([{ outputs: ['[1,2]'] }])
})
