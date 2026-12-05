// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { checkGladdoc } from '@gladoffice/gladdoc'
import { resolveInput } from '../fs'
import { readGladdoc } from '../formats/gladdoc'
import { withUnreadNames } from '../package-folder'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb !== 'check')
    throw new CliError(EXIT.usage, 'expected "gladdoc check <file>"', undefined, {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help gladdoc`',
    })
  const path = resolveInput(file, ctx, 'docx')
  const source = await readGladdoc(path)
  if (!source)
    throw new CliError(EXIT.file, `${basename(path)} is not a .gladdoc`, undefined, {
      reason: 'invalid_file',
      suggestion: 'give a .gladdoc file or folder (it holds a mimetype entry)',
    })
  // a file beside a folder's package is warned about by its name, never read
  const issues = checkGladdoc(
    source.form === 'folder' ? withUnreadNames(path, source.files) : source.files,
  )
  const errors = issues.filter((i) => i.severity === 'error')
  const lines = issues.map(
    (i) => `${i.path}${i.line ? `:${i.line}` : ''}: ${i.severity}: ${i.message}`,
  )
  // counts as every checker gives them (--fail-on reads them)
  const counts = { error: errors.length, warning: issues.length - errors.length, info: 0 }
  const detail = { form: source.form, entries: source.files.size, issues, counts }
  if (!errors.length)
    return {
      summary: [
        `${basename(path)}: ${issues.length ? `${issues.length} warning(s)` : 'no issues'}`,
        ...lines,
      ].join('\n'),
      detail,
    }
  throw new CliError(
    EXIT.file,
    `${basename(path)}: ${errors.length} error(s)\n${lines.join('\n')}`,
    detail,
    {
      reason: 'invalid_file',
      suggestion:
        'fix each line named (a merge conflict: keep the wanted lines between the markers and delete the markers), then check again',
    },
  )
}
