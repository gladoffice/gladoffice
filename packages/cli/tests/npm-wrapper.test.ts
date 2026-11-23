// SPDX-License-Identifier: Apache-2.0
// npm's Windows wrappers are started as node and their script, never through cmd
// (docs/spec/ai-acp.md, The program's PATH). Runs on every platform with fake files.
import { describe, expect, it } from 'vitest'
import { isWindowsBatch, resolveNpmWrapper } from '../src/live/npm-wrapper'

const DIR = 'C:\\Users\\u\\AppData\\Roaming\\npm'
const WRAPPER = `${DIR}\\copilot.cmd`
const SCRIPT = `${DIR}\\node_modules\\@github\\copilot\\index.js`

/** cmd-shim 4+ (npm 7 and later). */
const CURRENT = `@ECHO off\r
GOTO start\r
:find_dp0\r
SET dp0=%~dp0\r
EXIT /b\r
:start\r
SETLOCAL\r
CALL :find_dp0\r
\r
IF EXIST "%dp0%\\node.exe" (\r
  SET "_prog=%dp0%\\node.exe"\r
) ELSE (\r
  SET "_prog=node"\r
  SET PATHEXT=%PATHEXT:;.JS;=;%\r
)\r
\r
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@github\\copilot\\index.js" %*\r
`
/** Older npm. */
const OLD = `@IF EXIST "%~dp0\\node.exe" (\r
  "%~dp0\\node.exe"  "%~dp0\\node_modules\\@github\\copilot\\index.js" %*\r
) ELSE (\r
  @SETLOCAL\r
  @SET PATHEXT=%PATHEXT:;.JS;=;%\r
  node  "%~dp0\\node_modules\\@github\\copilot\\index.js" %*\r
)\r
`

function io(text: string | null, present: string[], node: string | null = 'C:\\node\\node.exe') {
  return {
    read: () => text,
    isFile: (file: string) => present.includes(file),
    node: () => node,
  }
}

describe('npm wrappers', () => {
  it('an npm wrapper on Windows starts node with its script and other wrappers are refused', () => {
    expect(isWindowsBatch('C:\\x\\a.CMD')).toBe(true)
    expect(isWindowsBatch('C:\\x\\a.bat')).toBe(true)
    expect(isWindowsBatch('C:\\x\\a.exe')).toBe(false)

    const args = ['--acp', '--stdio', '"quoted" & calc', '%PATH%']
    for (const text of [CURRENT, OLD]) {
      // node.exe beside the wrapper wins; the agent's arguments follow as they are
      expect(resolveNpmWrapper(WRAPPER, args, io(text, [SCRIPT, `${DIR}\\node.exe`]))).toEqual({
        command: `${DIR}\\node.exe`,
        args: [SCRIPT, ...args],
      })
      // else node on the PATH
      expect(resolveNpmWrapper(WRAPPER, [], io(text, [SCRIPT]))).toEqual({
        command: 'C:\\node\\node.exe',
        args: [SCRIPT],
      })
      // no node at all, or the script missing
      expect(resolveNpmWrapper(WRAPPER, [], io(text, [SCRIPT], null))).toBeNull()
      expect(resolveNpmWrapper(WRAPPER, [], io(text, []))).toBeNull()
    }
    // not npm's: a plain batch file, another interpreter, a script outside the folder
    expect(resolveNpmWrapper(WRAPPER, [], io('@echo off\r\ncalc.exe %*\r\n', [SCRIPT]))).toBeNull()
    expect(
      resolveNpmWrapper(
        WRAPPER,
        [],
        io(CURRENT.replaceAll('node.exe', 'sh.exe').replace('_prog=node"', '_prog=sh"'), [SCRIPT]),
      ),
    ).toBeNull()
    const outside = CURRENT.replace(
      'node_modules\\@github\\copilot\\index.js',
      '..\\..\\evil\\index.js',
    )
    expect(resolveNpmWrapper(WRAPPER, [], io(outside, ['C:\\Users\\u\\evil\\index.js']))).toBeNull()
    // a batch file that mentions node and passes a sibling file to another program
    const config = `${DIR}\\config.js`
    const lookalike =
      '@echo off\r\nrem node is optional\r\n"%~dp0\\agent.exe" "%~dp0\\config.js" %*\r\n'
    expect(resolveNpmWrapper(WRAPPER, [], io(lookalike, [config]))).toBeNull()
    // npm's shapes with a line added, or with the script handed to another program
    const extra = CURRENT.replace('SETLOCAL\r\n', 'SETLOCAL\r\ncalc.exe\r\n')
    expect(resolveNpmWrapper(WRAPPER, [], io(extra, [SCRIPT]))).toBeNull()
    const other = OLD.replace('node  "%~dp0', 'agent.exe  "%~dp0')
    expect(resolveNpmWrapper(WRAPPER, [], io(other, [SCRIPT]))).toBeNull()
    const twoScripts = OLD.replace('copilot\\index.js" %*\r\n)', 'copilot\\other.js" %*\r\n)')
    expect(
      resolveNpmWrapper(
        WRAPPER,
        [],
        io(twoScripts, [SCRIPT, `${DIR}\\node_modules\\@github\\copilot\\other.js`]),
      ),
    ).toBeNull()
    // line endings and spacing as npm may write them still match
    expect(
      resolveNpmWrapper(WRAPPER, [], io(CURRENT.replaceAll('\r\n', '\n'), [SCRIPT]))?.args,
    ).toEqual([SCRIPT])
    // unreadable or too large
    expect(resolveNpmWrapper(WRAPPER, [], io(null, [SCRIPT]))).toBeNull()
  })
})
