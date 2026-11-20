// SPDX-License-Identifier: Apache-2.0
// Code & Text's English aliases (docs/spec/command-search.md, Search quality): what people type
// when they do not know our name for a command, keyed by command id.
export default {
  'toolbar.find': 'search, replace, look up, locate, find and replace',
  'toolbar.wrap': 'word wrap, soft wrap, line wrap, long lines, wrap text',
  'toolbar.checkSpelling': 'spell check, spellcheck, spelling, typos, proofread',
  'toolbar.preview': 'render, rendered view, side by side, split view, live preview',
  'toolbar.outline': 'headings, table of contents, toc, sections, navigate, jump to heading',
  'toolbar.syntax': 'language, highlighting, syntax highlighting, mode, file type',
  'toolbar.syntax.plain': 'text, txt, no highlighting, none',
  'toolbar.syntax.markdown': 'md, readme',
  'toolbar.syntax.html': 'web page, htm',
  'toolbar.syntax.css': 'stylesheet, styles',
  'toolbar.syntax.javascript': 'js, node, ecmascript',
  'toolbar.syntax.typescript': 'ts, tsx',
  'toolbar.syntax.yaml': 'yml',
  'toolbar.syntax.python': 'py',
  'toolbar.syntax.batch': 'bat, cmd',
  'toolbar.syntax.cpp': 'c plus plus, cxx, hpp',
  'toolbar.syntax.csharp': 'c sharp, cs, dotnet',
  'toolbar.syntax.go': 'golang',
  'toolbar.syntax.latex': 'tex',
  'toolbar.syntax.powershell': 'ps1, pwsh',
  'toolbar.syntax.ruby': 'rb',
  'toolbar.syntax.rust': 'rs',
  'status.encoding':
    'charset, character set, utf-8, utf8, gbk, shift jis, reopen with encoding, save with encoding, bom',
  'status.lineEnding':
    'eol, newline, line breaks, crlf, lf, windows line endings, unix line endings',
  'shortcut.gotoLine': 'jump to line, line number, goto',
  'file.exportWord': 'docx, word document, convert to word',
  'file.exportEpub': 'ebook, e-book, convert to epub',
  'file.print': 'printer, pdf, paper',
} satisfies Record<string, string>
