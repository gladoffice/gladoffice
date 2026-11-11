// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { language, StringStream, type StreamParser } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { loadSyntax, syntaxFor, syntaxNames } from '../src/languages'

/** docs/spec/viewers.md, More formats: the new files and the syntax each is read as. */
const files: Record<string, string> = {
  'paper.tex': 'latex',
  'query.sql': 'sql',
  'main.c': 'c',
  'main.cpp': 'cpp',
  'main.cc': 'cpp',
  'main.h': 'c',
  'main.hpp': 'cpp',
  'Main.java': 'java',
  'Main.kt': 'kotlin',
  'main.go': 'go',
  'main.rs': 'rust',
  'app.rb': 'ruby',
  'index.php': 'php',
  'App.swift': 'swift',
  'Program.cs': 'csharp',
  'init.lua': 'lua',
  'plot.R': 'r',
  'tool.pl': 'perl',
  'build.bat': 'batch',
  'setup.ps1': 'powershell',
  Dockerfile: 'dockerfile',
  dockerfile: 'dockerfile',
  DOCKERFILE: 'dockerfile',
  Makefile: 'makefile',
  makefile: 'makefile',
}

describe('more languages in Code & Text', () => {
  it('reads each new file name as its language, Dockerfile and Makefile by name in any case', () => {
    for (const [name, syntax] of Object.entries(files)) expect(syntaxFor(name), name).toBe(syntax)
    // a name only containing the word is not one of them; subtitles stay plain text
    expect(syntaxFor('Dockerfile.txt')).toBe('plain')
    expect(syntaxFor('movie.srt')).toBe('plain')
    expect(syntaxFor('movie.vtt')).toBe('plain')
    expect(syntaxFor('server.log')).toBe('plain')
  })

  it('each new language loads its highlighter on use', async () => {
    // no language pack is imported up front: each is a dynamic import (its own chunk)
    const read = (file: string) => readFileSync(join(import.meta.dirname, '../src', file), 'utf8')
    for (const file of ['languages.ts', 'legacy-languages.ts']) {
      const source = read(file)
      expect(source).not.toMatch(/^import [^\n]*['"]@codemirror\/(?:lang-|legacy-modes)/m)
    }
    expect(read('languages.ts')).not.toMatch(
      /^import [^\n]*['"]\.\/(?:legacy-languages|batch-mode)['"]/m,
    )
    for (const syntax of new Set(Object.values(files))) {
      expect(syntaxNames, syntax).toHaveProperty(syntax)
      const extension = await loadSyntax(syntax as never, `x.${syntax}`)
      expect(extension, syntax).not.toBeNull()
      const state = EditorState.create({ doc: 'x', extensions: extension! })
      // a highlighting language, not just an empty extension
      expect(state.facet(language), syntax).not.toBeNull()
    }
  })

  it('the batch and PHP modes, our own, mark comments, variables and keywords', async () => {
    const tokens = (parser: StreamParser<unknown>, line: string) => {
      const state = parser.startState!(2)
      const stream = new StringStream(line, 2, 2)
      const out: string[] = []
      while (!stream.eol()) {
        stream.start = stream.pos
        const style = parser.token(stream, state)
        if (style) out.push(`${style}:${stream.current()}`)
      }
      return out
    }
    const { batch } = await import('../src/batch-mode')
    expect(tokens(batch, 'rem a comment')).toEqual(['comment:rem a comment'])
    expect(tokens(batch, ':: also one')).toEqual(['comment::: also one'])
    expect(tokens(batch, 'if exist %FILE% echo "done"')).toEqual([
      'keyword:if',
      'keyword:exist',
      'variable-2:%FILE%',
      'keyword:echo',
      'string:"done"',
    ])
    const { clike } = await import('@codemirror/legacy-modes/mode/clike')
    const { php } = await import('../src/legacy-languages')
    expect(tokens(php(clike), 'echo $name; # note')).toEqual([
      'keyword:echo',
      'variable-2:$name',
      'comment:# note',
    ])
  })
})
