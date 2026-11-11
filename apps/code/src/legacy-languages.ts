// SPDX-License-Identifier: Apache-2.0
// The languages CodeMirror highlights with its legacy stream modes
// (@codemirror/legacy-modes). This module and each mode load only when a file of the
// language opens or the syntax is picked (docs/spec/viewers.md, More formats).
import { StreamLanguage, type StreamParser, type StringStream } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import type { LegacySyntax } from './languages'

const words = (list: string): Record<string, boolean> =>
  Object.fromEntries(list.split(' ').map((word) => [word, true]))

/** The stream parser of each language, its mode module imported on use. */
const parsers: Record<LegacySyntax, () => Promise<StreamParser<unknown>>> = {
  batch: async () => (await import('./batch-mode')).batch,
  c: async () => (await import('@codemirror/legacy-modes/mode/clike')).c,
  cpp: async () => (await import('@codemirror/legacy-modes/mode/clike')).cpp,
  csharp: async () => (await import('@codemirror/legacy-modes/mode/clike')).csharp,
  java: async () => (await import('@codemirror/legacy-modes/mode/clike')).java,
  kotlin: async () => (await import('@codemirror/legacy-modes/mode/clike')).kotlin,
  php: async () => php((await import('@codemirror/legacy-modes/mode/clike')).clike),
  dockerfile: async () => (await import('@codemirror/legacy-modes/mode/dockerfile')).dockerFile,
  go: async () => (await import('@codemirror/legacy-modes/mode/go')).go,
  latex: async () => (await import('@codemirror/legacy-modes/mode/stex')).stex,
  lua: async () => (await import('@codemirror/legacy-modes/mode/lua')).lua,
  // make has no mode of its own; the shell mode reads its comments, variables and recipes
  makefile: async () => (await import('@codemirror/legacy-modes/mode/shell')).shell,
  perl: async () => (await import('@codemirror/legacy-modes/mode/perl')).perl,
  powershell: async () => (await import('@codemirror/legacy-modes/mode/powershell')).powerShell,
  r: async () => (await import('@codemirror/legacy-modes/mode/r')).r,
  ruby: async () => (await import('@codemirror/legacy-modes/mode/ruby')).ruby,
  rust: async () => (await import('@codemirror/legacy-modes/mode/rust')).rust,
  sql: async () => (await import('@codemirror/legacy-modes/mode/sql')).standardSQL,
  swift: async () => (await import('@codemirror/legacy-modes/mode/swift')).swift,
}

export async function legacyLanguage(syntax: LegacySyntax): Promise<Extension> {
  return StreamLanguage.define(await parsers[syntax]())
}

/**
 * PHP code as a C-like language (the legacy modes have no PHP mode): its keywords,
 * `$variables` and `#` comments. HTML around `<?php … ?>` is not highlighted.
 */
export function php(clike: typeof import('@codemirror/legacy-modes/mode/clike').clike) {
  return clike({
    name: 'php',
    keywords: words(
      'abstract and array as break callable case catch class clone const continue declare ' +
        'default do echo else elseif empty enddeclare endfor endforeach endif endswitch ' +
        'endwhile enum extends final finally fn for foreach function global goto if ' +
        'implements include include_once instanceof insteadof interface isset list match ' +
        'namespace new or print private protected public readonly require require_once ' +
        'return static switch throw trait try unset use var while xor yield',
    ),
    blockKeywords: words('catch do else elseif for foreach if switch try while finally'),
    atoms: words('true false null TRUE FALSE NULL __CLASS__ __DIR__ __FILE__ __LINE__'),
    multiLineStrings: true,
    hooks: {
      $: (stream: StringStream) => {
        stream.eatWhile(/[\w$]/)
        return 'variable-2'
      },
      '#': (stream: StringStream) => {
        stream.skipToEnd()
        return 'comment'
      },
    },
  })
}
