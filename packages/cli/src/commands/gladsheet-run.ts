// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { checkGladsheet, gladsheetToXlsx, type GladsheetIssue } from '@gladoffice/gladsheet'
import { flagBool } from '../args'
import { resolveInput } from '../fs'
import { readGladsheet, writeGladsheet } from '../formats/gladsheet'
import { withUnreadNames } from '../package-folder'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

/** One issue on one line: where (file and line, else the cells), severity and sentence. */
function issueLine(i: GladsheetIssue): string {
  const where = i.line ? `${i.path}:${i.line}` : (i.path ?? '')
  const cells = i.cells?.length ? ` (${i.cells.join(', ')})` : ''
  return `${where}: ${i.severity}: ${i.message}${cells}`
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb !== 'check')
    throw new CliError(EXIT.usage, 'expected "gladsheet check <file>"', undefined, {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help gladsheet`',
    })
  const path = resolveInput(file, ctx, 'xlsx')
  const source = await readGladsheet(path)
  if (!source)
    throw new CliError(EXIT.file, `${basename(path)} is not a .gladsheet`, undefined, {
      reason: 'invalid_file',
      suggestion: 'give a .gladsheet file or folder (it holds a mimetype entry)',
    })
  // a file beside a folder's package is warned about by its name, never read
  const checked = (files: typeof source.files) =>
    checkGladsheet(source.form === 'folder' ? withUnreadNames(path, files) : files)
  let issues = checked(source.files)
  let rewritten: Record<string, unknown> | undefined
  // a person checked the named cells: the file is written again with the marks collapsed
  if (flagBool(args, 'reviewed') && !issues.some((i) => i.severity === 'error')) {
    rewritten = await writeGladsheet(path, gladsheetToXlsx(source.files), {
      form: source.form,
      previous: source.files,
      reviewed: true,
    })
    issues = checked((await readGladsheet(path))!.files)
  }
  const failing = issues.filter((i) => i.severity !== 'warning')
  const lines = issues.map(issueLine)
  const detail = {
    form: source.form,
    entries: source.files.size,
    issues,
    ...(rewritten ? { reviewed: rewritten } : {}),
  }
  if (!failing.length)
    return {
      summary: [
        `${basename(path)}: ${issues.length ? `${issues.length} warning(s)` : 'no issues'}${rewritten ? '; the review marks are cleared' : ''}`,
        ...lines,
      ].join('\n'),
      ...(rewritten ? { outputPath: path } : {}),
      detail,
    }
  const errors = failing.filter((i) => i.severity === 'error').length
  const review = failing.length - errors
  throw new CliError(
    EXIT.file,
    `${basename(path)}: ${[errors ? `${errors} error(s)` : '', review ? `${review} to review` : ''].filter(Boolean).join(', ')}\n${lines.join('\n')}`,
    detail,
    errors
      ? {
          reason: 'invalid_file',
          suggestion:
            'fix each line named (a merge conflict: keep the wanted lines between the markers and delete the markers), then check again',
        }
      : {
          reason: 'invalid_file',
          suggestion: `a git merge joined row moves the text could not reconcile: check the rows and formulas named, fix them with \`gladoffice sheet apply\` if needed, then run \`gladoffice gladsheet check ${basename(path)} --reviewed\``,
        },
  )
}
