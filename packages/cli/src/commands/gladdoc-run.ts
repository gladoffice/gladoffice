// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { checkGladdoc } from '@gladoffice/gladdoc'
import { resolveInput } from '../fs'
import { readGladdoc } from '../formats/gladdoc'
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
  const source = readGladdoc(path)
  if (!source)
    throw new CliError(EXIT.file, `${basename(path)} is not a .gladdoc`, undefined, {
      reason: 'invalid_file',
      suggestion: 'give a .gladdoc file or folder (it holds a mimetype entry)',
    })
  const issues = checkGladdoc(source.files)
  if (!issues.length)
    return {
      summary: `${basename(path)}: no issues (${source.form}, ${source.files.size} entries)`,
      detail: { form: source.form, entries: source.files.size, issues: [] },
    }
  const lines = issues.map((i) => `${i.path ?? ''}${i.line ? `:${i.line}` : ''}: ${i.message}`)
  throw new CliError(
    EXIT.file,
    `${basename(path)}: ${issues.length} issue(s)\n${lines.join('\n')}`,
    { form: source.form, issues },
    {
      reason: 'invalid_file',
      suggestion:
        'fix each line named (a merge conflict: keep the wanted lines between the markers and delete the markers), then check again',
    },
  )
}
