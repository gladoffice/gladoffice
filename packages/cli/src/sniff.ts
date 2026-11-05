// SPDX-License-Identifier: Apache-2.0
// What an Office input really is, by its bytes, before an engine reads it: an empty or
// truncated file, a text file renamed .docx, a legacy or encrypted file and a workbook given
// to a Word command each get one sentence saying so (docs/spec/ai.md, Outside agents),
// instead of the parser's "end of central directory not found".
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { FAMILY, readZipDirectory } from './limits'
import { CliError, EXIT } from './result'

export type OfficeFamily = 'docx' | 'xlsx' | 'pptx'

const NAME: Record<OfficeFamily, string> = {
  docx: 'a Word document',
  xlsx: 'an Excel workbook',
  pptx: 'a PowerPoint presentation',
}
const READER: Record<OfficeFamily, string> = {
  docx: 'gladoffice docs read',
  xlsx: 'gladoffice sheet read',
  pptx: 'gladoffice slides read',
}
const MAIN_PART: Record<string, OfficeFamily> = {
  'word/document.xml': 'docx',
  'xl/workbook.xml': 'xlsx',
  'ppt/presentation.xml': 'pptx',
}

function head(path: string, length: number): Buffer {
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    return buf.subarray(0, readSync(fd, buf, 0, length, 0))
  } finally {
    closeSync(fd)
  }
}

/** The family the file's own parts say, or what is wrong with it. */
function sniffOffice(path: string): { family: OfficeFamily } | { problem: string } {
  if (statSync(path).size === 0) return { problem: 'is empty (0 bytes)' }
  const start = head(path, 512)
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const dir = readZipDirectory(path)
    if (!dir)
      return {
        problem:
          'is cut off: its ZIP directory is missing (an incomplete download or copy); get the whole file again',
      }
    for (const entry of dir.entries) {
      const family = MAIN_PART[entry.name]
      if (family) return { family }
    }
    return {
      problem:
        'is a ZIP archive without word/document.xml, xl/workbook.xml or ppt/presentation.xml, so not an Office document',
    }
  }
  if (start.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])))
    return {
      problem:
        'is an OLE compound file: a legacy .doc, .xls or .ppt, or a password-protected Office file; save it as .docx, .xlsx or .pptx without a password in Office first',
    }
  if (start.subarray(0, 5).toString('latin1') === '%PDF-')
    return { problem: 'is a PDF, not a ZIP package; read it with `gladoffice pdf read`' }
  const text = !start.includes(0)
  return {
    problem: text
      ? 'is plain text, not a ZIP package as Office files are'
      : 'is not a ZIP package as Office files are',
  }
}

/**
 * The kind a file's bytes say when they are an Office package or a PDF, else undefined
 * (text, or anything else). `info` describes a .docx saved as .txt as the docx it is.
 */
export function sniffFormat(path: string): OfficeFamily | 'pdf' | undefined {
  if (statSync(path).size === 0) return undefined
  if (head(path, 5).toString('latin1') === '%PDF-') return 'pdf'
  const found = sniffOffice(path)
  return 'family' in found ? found.family : undefined
}

/**
 * Refuses an Office input that is broken or of another kind than `expected` (the command's)
 * or than its own extension says. A file whose extension is not an Office one and that is not
 * a ZIP package is left to the command (sheet read takes a CSV).
 */
export function assertOfficeInput(path: string, ext: string, expected?: OfficeFamily): void {
  const named = FAMILY[ext]
  const want = expected ?? named
  if (!want) return
  const found = sniffOffice(path)
  const name = basename(path)
  if ('problem' in found) {
    if (!named) return
    throw new CliError(EXIT.conversion, `${name} ${found.problem}`, undefined, {
      reason: 'invalid_file',
      suggestion: 'check the file: it cannot be opened as it is',
    })
  }
  if (found.family === want && (!named || named === found.family)) return
  const renamed = named && named !== found.family ? ` named .${ext}` : ''
  throw new CliError(
    EXIT.usage,
    `${name} is ${NAME[found.family]}${renamed}, not ${NAME[want]}`,
    { found: found.family, expected: want },
    {
      reason: 'invalid_file',
      suggestion:
        found.family === want
          ? `rename it to .${found.family}`
          : `use the ${found.family === 'docx' ? 'docs' : found.family === 'xlsx' ? 'sheet' : 'slides'} tools for it (\`${READER[found.family]}\`)`,
    },
  )
}
