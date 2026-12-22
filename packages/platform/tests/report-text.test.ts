// SPDX-License-Identifier: Apache-2.0
// What a bug report shows of an error (docs/spec/quality.md, Bug reports, No file names and
// No document text). The parser messages are the ones Chromium 151, Firefox 153 and WebKit
// 26.5 gave for a document about "Salary of Anna" and the name "Secret plan".
import { describe, expect, it } from 'vitest'
import table from '../src/conversions.json'
import { reportMessage, reportStack } from '../src/report-text'

const shown = (text: string) => reportMessage(text, [])

describe('the text of a bug report', () => {
  it.each([
    [
      `Unexpected token 'S', "{"note": Salary of "... is not valid JSON`,
      '<text> is not valid JSON',
    ],
    [
      `Unexpected token 'S', ...", "note": Salary of "... is not valid JSON`,
      '<text> is not valid JSON',
    ],
    [`Unexpected token 'S', "Salary of Anna" is not valid JSON`, '<text> is not valid JSON'],
    [
      `Unexpected token 'S', ..." 1,\n "b": Salary\n}" is not valid JSON`,
      '<text> is not valid JSON',
    ],
    // a song's reader puts the parser's words in its own
    [
      `Not a song: Unexpected token 'S', "{"note": Salary of "... is not valid JSON`,
      'Not a song: <text> is not valid JSON',
    ],
    [
      'JSON Parse error: Unexpected identifier "Salary"',
      'JSON Parse error: Unexpected identifier "<text>"',
    ],
    [
      'error on line 1 at column 25: Opening and ending tag mismatch: Salary line 1 and Anna\nBelow is a rendering of the page up to the first error.',
      'error on line 1 at column 25: Opening and ending tag mismatch: <text>',
    ],
    [
      "This page contains the following errors:error on line 1 at column 19: Entity 'secret' not defined\nBelow is a rendering",
      "This page contains the following errors:error on line 1 at column 19: Entity '<text>' not defined",
    ],
    [
      'XML Parsing Error: mismatched tag. Expected: </Salary>.\nLocation: about:blank\nLine Number 1, Column 23:<a><b>Salary of Anna</a>\n----------------------^',
      'XML Parsing Error: mismatched tag',
    ],
    [
      'XML Parsing Error: undefined entity\nLocation: about:blank\nLine Number 1, Column 11:<a>Salary &secret; of Anna</a>\n----------^',
      'XML Parsing Error: undefined entity',
    ],
    // a YAML reader's excerpt
    [
      'Bad indentation at line 2, column 1:\n\nSalary: Anna\n^',
      'Bad indentation at line 2, column 1:',
    ],
    [
      'URL constructor: Secret plan is not a valid URL.',
      'URL constructor: <text> is not a valid URL.',
    ],
    ['"Secret plan" cannot be parsed as a URL.', '"<text>" cannot be parsed as a URL.'],
    ['Cannot convert Salary to a BigInt', 'Cannot convert <text> to a BigInt'],
    [
      'Invalid regular expression: /Salary(/: Unterminated group',
      'Invalid regular expression: <path>',
    ],
    [
      "Failed to execute 'querySelector' on 'Document': 'Salary of ??' is not a valid selector.",
      "Failed to execute 'querySelector' on 'Document': '<text>' is not a valid selector.",
    ],
    [
      "Document.querySelector: 'Salary of ??' is not a valid selector",
      "Document.querySelector: '<text>' is not a valid selector",
    ],
    [
      'unexpected closing tag </Salary> at body level',
      'unexpected closing tag <tag> at body level',
    ],
    ['Sheet "Salaries "2026"" was not found', 'Sheet "<text>" was not found'],
    ["Anna's note “Salary” and «Secret» stay", "Anna's note “<text>” and «<text>» stay"],
    ['Salaries 2026!B4 no longer has the content', '<text>!B4 no longer has the content'],
  ])('document text is left out: %s', (message, expected) => {
    expect(shown(message)).toBe(expected)
  })

  it.each([
    ['/mnt/data/Secret merger/plan v2.docx is damaged', '<path> is damaged'],
    ['/tmp/Secret merger could not be opened', '<path>'],
    ['Cannot read \\\\server\\Secret share\\plan.docx', 'Cannot read <path>'],
    ['Cannot read D:/Secret merger/plan.key', 'Cannot read <path>'],
    ['Cannot read ~/Secret/plan.key', 'Cannot read <path>'],
    ['Cannot read file:///home/jane/Secret plan.pdf now', 'Cannot read file:<path> now'],
    ['ENOENT: no such file, open "/srv/Secret plan"', 'ENOENT: no such file, open "<text>"'],
    ['Cannot load https://contoso.example/secret?id=1', 'Cannot load <url>'],
  ])('a path or an address outside the app is left out: %s', (message, expected) => {
    expect(shown(message)).toBe(expected)
  })

  it.each([
    ['Secret merger.docx', '<file>'],
    ['Could not open Letter to Anna.gladdoc', 'Could not open <file>'],
    [
      'Open files failed: Smith, John (final).eml is too large',
      'Open files failed: <file> is too large',
    ],
    ['Secret folder/media/Anna.png: HTTP 404', '<file>: HTTP 404'],
  ])('a file name with spaces is left out whole: %s', (message, expected) => {
    expect(shown(message)).toBe(expected)
  })

  it('every kind of file the app opens is a file name in a report', () => {
    const opened = [...new Set(table.kinds.flatMap((kind) => kind.opens))]
    expect(opened).toContain('gladaudio')
    expect(opened.filter((ext) => shown(`Broken: Secret.${ext}`) !== 'Broken: <file>')).toEqual([])
  })

  it.each([
    "Cannot read properties of undefined (reading 'secret')",
    'can\'t access property "go", u.secret is undefined',
    "undefined is not an object (evaluating 'u.secret.go')",
    "Failed to construct 'URL': Invalid URL",
    'JSON.parse: unexpected character at line 1 column 10 of the JSON data',
    'Unterminated string in JSON at position 22 (line 1 column 23)',
    'Failed to fetch dynamically imported module: https://gladoffice.com/assets/docs-1a2b.js',
    'Unsupported type application/pdf or text/html',
  ])('what names only the program stays: %s', (message) => {
    expect(shown(message)).toBe(message)
  })

  it('a stack keeps the lines that name code and clears the message before them', () => {
    const chromium = [
      `SyntaxError: Unexpected token 'S', ..." 1,`,
      '    at Paris we met (Anna)',
      ' "b": Salary of "... is not valid JSON',
      '    at JSON.parse (<anonymous>)',
      '    at async Object.open [as go] (https://gladoffice.com/assets/docs-1a2b.js:4:4)',
      '    at https://gladoffice.com/assets/docs-1a2b.js:5:5',
      '    at g (/opt/My Apps/x.js:2:2)',
    ].join('\n')
    expect(reportStack(chromium, []).split('\n')).toEqual([
      'SyntaxError: <text> is not valid JSON',
      '    at JSON.parse (<anonymous>)',
      '    at async Object.open [as go] (https://gladoffice.com/assets/docs-1a2b.js:4:4)',
      '    at https://gladoffice.com/assets/docs-1a2b.js:5:5',
      '    at g (<path>)',
    ])
    // Firefox and WebKit start with the frames
    const others = [
      'parse@[native code]',
      'open@https://gladoffice.com/assets/docs-1a2b.js:4:4',
      '@file:///home/jane/Secret/x.js:1:1',
      'anna@contoso.example',
    ].join('\n')
    expect(reportStack(others, []).split('\n')).toEqual([
      'parse@[native code]',
      'open@https://gladoffice.com/assets/docs-1a2b.js:4:4',
      '@file:<path>',
    ])
  })

  it('a very long message is cleared quickly', () => {
    // hang guard: a pattern that backtracks takes minutes here, a linear one milliseconds
    const started = performance.now()
    expect(shown('Salary of Anna '.repeat(100_000)).length).toBeLessThan(1100)
    expect(performance.now() - started).toBeLessThan(2000)
  })
})
