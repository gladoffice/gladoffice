// SPDX-License-Identifier: Apache-2.0
import { flagBool, flagString, type ParsedArgs } from '../args'
import { dates, holidays, zones } from '../formats/everyday/days'
import { guess, unknownField, wrong, type Answer, type Input } from '../formats/everyday/input'
import { calc, loan, percent, units } from '../formats/everyday/sums'
import { readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import {
  EVERYDAY,
  EVERYDAY_NAMES,
  everydayCommand,
  fieldsOf,
  OBJECTS,
  type EverydayName,
} from './everyday'

const qr = () => import('../formats/everyday/qr')
const RUN: Record<
  EverydayName,
  (input: Input, ctx: CommandContext, out: string | undefined, force: boolean) => Answer
> = {
  calc,
  percent,
  loan,
  units,
  zones,
  dates,
  holidays,
  qr_make: async (...given) => (await qr()).qrMake(...given),
  qr_read: async (input, ctx) => (await qr()).qrRead(input, ctx),
}

/** options that are no field */
const OPTIONS = ['input', 'out', 'force']

function parsed(json: string, option: string): unknown {
  try {
    return JSON.parse(json)
  } catch {
    // the parser's own message quotes the text, which may hold a network's password
    throw wrong(
      `--${option} is no JSON`,
      'write an object such as {"name":"Cafe"}, in single quotes on a command line',
      undefined,
      'invalid_json',
    )
  }
}

/** the fields, as flags or as the JSON object of --input */
function inputOf(args: ParsedArgs, ctx: CommandContext): Input {
  const flags = everydayCommand.options!.filter(
    ({ name }) => !OPTIONS.includes(name) && args.flags[name] !== undefined,
  )
  if (args.flags.input === undefined)
    return Object.fromEntries(
      flags.map(({ name, value }) => {
        const given = value ? flagString(args, name) : true
        return [name, OBJECTS.has(name) ? parsed(String(given), name) : given]
      }),
    )
  if (flags.length)
    throw wrong(`give the fields as flags or in --input, not both (--${flags[0]!.name})`)
  const read = parsed(readOpsInput(args, ctx, 'input').text, 'input')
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
      // not said which: it may be a piece of --wifi that the shell has cut
      `everyday ${name} takes its fields as flags only`,
      'quote a value that has spaces',
      Object.keys(EVERYDAY[name].fields).map((field) => `--${field}`),
    )
  const input = inputOf(args, ctx)
  const fields = fieldsOf(name)!
  const unknown = unknownField(input, fields)
  if (unknown !== undefined)
    throw wrong(
      `everyday ${name} has no field ${unknown.slice(0, 60)}`,
      guess(unknown, fields) ?? `use ${fields.join(', ')}`,
      fields,
      'unknown_field',
    )
  const out = flagString(args, 'out')
  if (out !== undefined && name !== 'qr_make') throw wrong('--out is for qr_make only')
  return { ...(await RUN[name](input, ctx, out, flagBool(args, 'force'))), summaryOnly: true }
}
