// SPDX-License-Identifier: Apache-2.0
// Windows batch files (.bat) for CodeMirror's simple-mode: the legacy modes have none.
import { simpleMode } from '@codemirror/legacy-modes/mode/simple-mode'

export const batch = simpleMode({
  start: [
    { regex: /\s*@?(?:rem\b|::).*/i, token: 'comment', sol: true },
    { regex: /\s*:[\w.-]+/, token: 'def', sol: true },
    { regex: /"[^"]*"?/, token: 'string' },
    { regex: /%%~?\w|%~?[\w:]*%|%~?\d|![\w:]+!/, token: 'variable-2' },
    {
      regex:
        /(?:call|cd|choice|defined|do|echo|else|endlocal|equ|errorlevel|exist|exit|for|geq|goto|gtr|if|in|leq|lss|neq|not|pause|popd|pushd|set|setlocal|shift|start)\b/i,
      token: 'keyword',
    },
    { regex: /\d+/, token: 'number' },
    { regex: /[<>|&()@=]/, token: 'operator' },
    { regex: /\w+/, token: null },
  ],
  languageData: { name: 'batch', commentTokens: { line: 'rem' } },
})
