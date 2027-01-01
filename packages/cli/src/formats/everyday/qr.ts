// SPDX-License-Identifier: Apache-2.0
// `everyday qr_make` and `qr_read` (docs/spec/tools.md, Command line and MCP).
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import {
  contactText,
  fitsQr,
  qrLevels,
  qrReader,
  qrShape,
  qrSvg,
  readQrText,
  wifiText,
  type Picture,
  type QrContents,
  type WifiSecurity,
} from '@gladoffice/tools-core/qr'
import { extension, resolveInput, resolveOutput, writeChecked } from '../../fs'
import type { CommandContext } from '../../registry'
import { zxingWasmPath } from '../../resources'
import type { CommandResult } from '../../result'
import { pictureBrowser } from '../image-browser'
import { loadPicture } from '../image-file'
import { resvg } from '../resvg'
import { asGiven, guess, has, needed, text, unknownField, wrong, type Input } from './input'

/** an object field, each of its own fields known. No error here says what was given: it may be a password. */
function object(input: Input, field: string, fields: readonly string[]): Input {
  const value = input[field]
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw wrong(`\`${field}\` must be an object`, `its fields: ${fields.join(', ')}`, fields)
  const given = Object.fromEntries(Object.entries(value).filter(([, each]) => each !== null))
  const unknown = unknownField(given, fields)
  if (unknown !== undefined)
    throw wrong(
      `\`${field}\` has a field that it does not take`,
      guess(unknown, fields) ?? `its fields: ${fields.join(', ')}`,
      fields,
      'unknown_field',
    )
  return given
}

const WIFI = ['name', 'password', 'security', 'hidden']
const SECURITY = ['WPA', 'WEP', 'nopass'] as const satisfies readonly WifiSecurity[]

function wifi(input: Input): string {
  const given = object(input, 'wifi', WIFI)
  const { hidden, name, password = '' } = given
  if (typeof name !== 'string' || !name.trim())
    throw wrong('`name` of the network must be text, and not empty')
  if (typeof password !== 'string') throw wrong('`password` must be text')
  if (hidden !== undefined && typeof hidden !== 'boolean') throw wrong('`hidden` is true or false')
  const typed = text(given, 'security') ?? (password ? 'WPA' : 'nopass')
  const security = SECURITY.find((each) => each.toLowerCase() === typed.toLowerCase())
  if (!security)
    throw wrong('`security` is no kind of network', 'WPA stands for WPA2 and WPA3 too', SECURITY)
  if (security === 'nopass' && password) throw wrong('a network without security has no `password`')
  if (security !== 'nopass' && !password.trim())
    throw wrong(`a ${security} network needs its \`password\``)
  return wifiText({ name, password, security, hidden: !!hidden })
}

const CONTACT = ['firstName', 'lastName', 'phone', 'email', 'organization', 'website'] as const

function contact(input: Input): string {
  const given = object(input, 'contact', CONTACT)
  if (!CONTACT.some((field) => has(given, field)))
    throw wrong('`contact` is empty', `its fields: ${CONTACT.join(', ')}`, CONTACT)
  const field = (name: (typeof CONTACT)[number]) => asGiven(given, name) ?? ''
  return contactText({
    firstName: field('firstName'),
    lastName: field('lastName'),
    phone: field('phone'),
    email: field('email'),
    organization: field('organization'),
    website: field('website'),
  })
}

const MAKE = {
  text: { what: 'the text', of: (input: Input) => asGiven(input, 'text')! },
  wifi: { what: 'the network', of: wifi },
  contact: { what: 'the contact', of: contact },
}

export async function qrMake(
  input: Input,
  ctx: CommandContext,
  out: string | undefined,
  force: boolean,
): Promise<CommandResult> {
  const [kind, more] = (['text', 'wifi', 'contact'] as const).filter((field) => has(input, field))
  if (!kind || more)
    throw wrong(
      'qr_make takes one of `text`, `wifi` and `contact`',
      undefined,
      undefined,
      more ? 'invalid_argument' : 'missing_argument',
    )
  const { what, of } = MAKE[kind]
  const contents = of(input)
  const typed = text(input, 'level') ?? 'M'
  const level = qrLevels.find((each) => each === typed.toUpperCase())
  if (!level)
    throw wrong(`\`level\` is L, M, Q or H, not ${typed.slice(0, 60)}`, undefined, qrLevels)
  if (!fitsQr(contents, level))
    throw wrong(
      `${what} is too long for a QR code of level ${level}`,
      level === 'L' ? 'shorten it' : 'shorten it, or give a lower `level`',
      undefined,
      'out_of_range',
    )
  const svg = qrSvg(contents, { level })
  if (out === undefined)
    return { summary: `A QR code of ${what}, as SVG:\n${svg}`, detail: { svg } }

  const format = extension(out)
  if (format !== 'svg' && format !== 'png')
    throw wrong(`--out must end in .svg or .png: ${basename(out)}`, undefined, ['.svg', '.png'])
  const path = resolveOutput(out, ctx, { force, fresh: true })
  let bytes: Uint8Array = new TextEncoder().encode(svg)
  if (format === 'png') {
    const { Resvg } = await resvg()
    // at least 1,024 px across, whole px a module, as the Tools page saves it
    const { size } = qrShape(contents, level)
    const width = size * Math.ceil(1024 / size)
    bytes = new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  }
  await writeChecked(path, bytes)
  return { summary: `A QR code of ${what}: ${path}`, outputPath: path, detail: { format } }
}

/** the picture on white: a code may be drawn on nothing, which reads as black */
function onWhite({ data, width, height }: Picture): Picture {
  const out = new Uint8ClampedArray(data.length).fill(255)
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255
    for (let c = i; c < i + 3; c++) out[c] = data[c]! * alpha + 255 * (1 - alpha)
  }
  return { data: out, width, height }
}

function said(text: string, contents: QrContents): string {
  switch (contents.kind) {
    case 'link':
      return `a link to ${contents.host}: ${contents.url}`
    case 'wifi':
      return `the Wi-Fi network ${contents.name}`
    case 'contact':
      return `a contact: ${contents.fields.map(({ value }) => value).join(', ')}`
    default:
      return text
  }
}

export async function qrRead(input: Input, ctx: CommandContext): Promise<CommandResult> {
  const path = resolveInput(needed(input, 'file'), ctx)
  const browser = pictureBrowser(ctx.env)
  let picture: Picture
  try {
    picture = onWhite((await loadPicture(path, browser, ctx)).doc.flatten())
  } finally {
    await browser.close()
  }
  const read = await qrReader(new Uint8Array(readFileSync(zxingWasmPath())).buffer)
  const texts = await read(picture)
  return {
    summary: texts.length
      ? texts.map((each) => `QR code: ${said(each, readQrText(each))}`).join('\n')
      : `no QR code was found in ${basename(path)}`,
    detail: {
      codes: texts.map((each) => {
        const { kind, ...data } = readQrText(each)
        return { text: each, kind, ...(kind === 'text' ? {} : { data }) }
      }),
    },
  }
}
