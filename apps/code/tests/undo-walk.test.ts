// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, Text encodings and line endings: random edits, undone and redone,
// give back the text, its line endings and the bytes a Save writes, the file's own at the start.
import { flushSync } from 'svelte'
import { isolateHistory, undoDepth } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { pick, seeded, undoWalk } from '../../../tools/testing/undo-walk.mjs'
import { mountEditor } from '../src/index'

const utf8 = (text: string) => new TextEncoder().encode(text)
const FILES = {
  'lf.txt': utf8('one\ntwo\nthree\n'),
  'crlf.txt': utf8('one\r\ntwo\r\n'),
  'mixed.txt': utf8('one\ntwo\r\nthree\nfo\rur\n'),
  'gbk.txt': encodeText(
    '城市和人口，东京有三千七百万人。\n这是简体中文的文本。\n',
    'gb18030',
    false,
  )!,
  'utf16.txt': encodeText('name\r\n名前\r\n', 'utf-16le', true)!,
}

it.each(Object.entries(FILES))(
  'random edits of %s undo and redo to the same text and bytes',
  async (name, bytes) => {
    for (let seed = 1; seed <= 3; seed++) {
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, {
        file: { id: 'f', name, bytes, mimeType: 'text/plain', lastModified: 1 },
        lang: 'zh',
        platform: {},
        onDirty() {},
        onTitle() {},
      } as never)
      flushSync()
      const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
      const ending = () => host.querySelector<HTMLButtonElement>('.code-eol-picker')!
      const saved = async () => (await handle.save({ background: true })).bytes
      await undoWalk(
        {
          state: async () => ({
            text: JSON.stringify(view.state.sliceDoc()),
            ending: ending().textContent!.trim(),
            bytes: String(await saved()),
          }),
          depth: () => undoDepth(view.state),
          undo: () => (handle.undo!(), flushSync()),
          redo: () => (handle.redo!(), flushSync()),
          act: (random) => {
            const { length } = view.state.doc
            const from = Math.floor(random() * (length + 1))
            const kind = pick(random, ['type', 'paste', 'delete', 'replace', 'ending'] as const)
            if (kind === 'ending') {
              const other = ending().textContent!.trim() === 'LF' ? 'CRLF' : 'LF'
              ending().click()
              flushSync()
              host
                .querySelector<HTMLButtonElement>(`[data-group="eol"] [data-value="${other}"]`)!
                .click()
            } else if (kind === 'paste') {
              view.dispatch({ selection: { anchor: from } })
              view.dispatch(view.state.replaceSelection('p\r\nq\nr'), { userEvent: 'input.paste' })
            } else {
              const insert = { type: 'x', delete: '', replace: 'new\ntext' }[kind]
              const to = kind === 'type' ? from : Math.min(length, from + 4)
              view.dispatch({
                changes: { from: kind === 'replace' ? 0 : from, to, insert },
                // each its own step, as edits half a second apart are
                annotations: isolateHistory.of('full'),
              })
            }
            flushSync()
            return `walk ${seed}: ${kind}`
          },
        },
        seeded(seed),
        12,
      )
      while (handle.undo!());
      expect(await saved()).toBe(bytes)
      handle.dispose()
      host.remove()
    }
  },
)
