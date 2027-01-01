// SPDX-License-Identifier: Apache-2.0
import { flagString, type ParsedArgs } from '../args'
import { dates, holidays, zones } from '../formats/everyday/days'
import { wrong, type Answer, type Input } from '../formats/everyday/input'
import { calc, loan, percent, units } from '../formats/everyday/sums'
import { readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { didYouMean } from '../suggest'
import { EVERYDAY, EVERYDAY_NAMES, everydayCommand, type EverydayName } from './everyday'

const RUN: Record<EverydayName, (input: Input) => Answer> = {
  calc,
  percent,
  loan,
  units,
  zones,
  dates,
  holidays,
}

/** the fields, as flags or as the JSON object of --input */
function inputOf(args: ParsedArgs, ctx: CommandContext): Input {
  const flags = everydayCommand.options!.filter(
    ({ name }) => name !== 'input' && args.flags[name] !== undefined,
  )
  if (args.flags.input === undefined)
    return Object.fromEntries(
      flags.map(({ name, value }) => [name, value ? flagString(args, name) : true]),
    )
  if (flags.length)
    throw wrong(`give the fields as flags or in --input, not both (--${flags[0]!.name})`)
  const { text } = readOpsInput(args, ctx, 'input')
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch (err) {
    throw wrong(
      `--input is no JSON: ${(err as Error).message}`,
      undefined,
      undefined,
      'invalid_json',
    )
  }
  if (!read || typeof read !== 'object' || Array.isArray(read))
    throw wrong('--input must be a JSON object of fields')
  return Object.fromEntries(Object.entries(read).filter(([, value]) => value !== null))
}

const isName = (name: string): name is EverydayName => Object.hasOwn(EVERYDAY, name)

export const run: CommandDef['run'] = async (args, ctx) => {
  const [name, extra] = args.positionals
  if (!name || !isName(name))
    throw wrong(
      name ? `everyday has no ${name.slice(0, 60)}` : 'everyday needs the name of a function',
      (name && guess(name, EVERYDAY_NAMES)) || 'run `gladoffice guide everyday` for their fields',
      EVERYDAY_NAMES,
      name ? 'invalid_argument' : 'missing_argument',
    )
  if (extra !== undefined)
    throw wrong(
      `everyday ${name} takes its fields as flags, not ${extra.slice(0, 60)}`,
      'quote a value that has spaces',
      Object.keys(EVERYDAY[name].fields).map((field) => `--${field}`),
    )
  const input = inputOf(args, ctx)
  const fields = Object.keys(EVERYDAY[name].fields)
  const unknown = Object.keys(input).find((field) => !fields.includes(field))
  if (unknown !== undefined)
    throw wrong(
      `everyday ${name} has no field ${unknown.slice(0, 60)}`,
      guess(unknown, fields) ?? `use ${fields.join(', ')}`,
      fields,
      'unknown_field',
    )
  return { ...(await RUN[name](input)), summaryOnly: true }
}

function guess(typed: string, names: readonly string[]): string | undefined {
  const near = didYouMean(typed, names)
  return near && `did you mean ${near}?`
}
