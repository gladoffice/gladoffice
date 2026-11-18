// SPDX-License-Identifier: Apache-2.0
import { DEDICATED } from '../exports/dedicated'
import type { CommandDef, OptionDef } from '../registry'
import { audioCommand } from './audio'
import { convertCommand } from './convert'
import { musicCommand } from './music'
import { renderCommand } from './render'
import { svgCommand } from './svg'

/** the dedicated commands' definitions, by their first word */
export const COMMAND_DEFS: Record<string, CommandDef> = {
  render: renderCommand,
  music: musicCommand,
  audio: audioCommand,
  svg: svgCommand,
}

/** convert's options, then each dedicated command's options it passes through */
function options(): OptionDef[] {
  const all: OptionDef[] = (convertCommand.options ?? []).map((o) =>
    o.name === 'to'
      ? { ...o, description: 'the format to make (leave out to list them with their commands)' }
      : o.name === 'out'
        ? { ...o, description: 'the output file (render: folder; default: beside the file)' }
        : o,
  )
  for (const d of DEDICATED) {
    const def = COMMAND_DEFS[d.command.split(' ')[0]!]
    for (const name of d.options) {
      const option = def?.options?.find((o) => o.name === name)
      if (option && !all.some((o) => o.name === name))
        all.push({ ...option, description: `${d.command}: ${option.description}` })
    }
  }
  return all
}

/** The front door for finished work (docs/spec/conversions.md, Export front door). */
export const exportCommand: CommandDef = {
  name: 'export',
  summary:
    'What a file can become and which command makes it; with --to, makes it (convert, render, music render, audio render or svg export). Every route: `gladoffice guide export`.',
  usage: 'export <file> [--to <format>] [--out <path>] [--force] [options of the command it runs]',
  options: options(),
  run: (args, ctx) => import('./export-run').then((m) => m.run(args, ctx)),
}
