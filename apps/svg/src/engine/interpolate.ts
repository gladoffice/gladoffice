import type { AnimatableProperty, KeyframeValue } from '../model/types'

interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

interface PathSegment {
  command: string
  values: number[]
}

const PATH_ARITY: Record<string, number> = {
  M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function parseRgbComponent(value: string): number | null {
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return null
  return clamp(value.endsWith('%') ? parsed * 2.55 : parsed, 0, 255)
}

function parseAlpha(value: string | undefined): number | null {
  if (value === undefined) return 1
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return null
  return clamp(value.endsWith('%') ? parsed / 100 : parsed, 0, 1)
}

function parseColor(value: string): Rgba | null {
  const text = value.trim()
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    const expanded = hex[1].length === 3
      ? hex[1].split('').map((digit) => digit + digit).join('')
      : hex[1]
    return {
      r: Number.parseInt(expanded.slice(0, 2), 16),
      g: Number.parseInt(expanded.slice(2, 4), 16),
      b: Number.parseInt(expanded.slice(4, 6), 16),
      a: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1,
    }
  }

  const functional = text.match(/^(rgb|rgba)\((.*)\)$/i)
  if (!functional) return null
  const body = functional[2].trim()
  const commaParts = body.includes(',') ? body.split(',').map((part) => part.trim()) : null
  const slashParts = commaParts ? null : body.split('/').map((part) => part.trim())
  const components = commaParts ?? slashParts![0].split(/\s+/)
  const alphaText = commaParts ? components[3] : slashParts![1] ?? components[3]
  if (components.length < 3 || components.length > 4) return null
  const r = parseRgbComponent(components[0])
  const g = parseRgbComponent(components[1])
  const b = parseRgbComponent(components[2])
  const a = parseAlpha(alphaText)
  return r === null || g === null || b === null || a === null ? null : { r, g, b, a }
}

function byte(value: number): string {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
}

function formatNumber(value: number, precision = 6): string {
  const rounded = Number(value.toFixed(precision))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function formatColor(value: Rgba): string {
  const r = Math.round(clamp(value.r, 0, 255))
  const g = Math.round(clamp(value.g, 0, 255))
  const b = Math.round(clamp(value.b, 0, 255))
  const alpha = clamp(value.a, 0, 1)
  if (alpha >= 1 - 1e-9) return `#${byte(r)}${byte(g)}${byte(b)}`
  return `rgba(${r},${g},${b},${formatNumber(alpha)})`
}

function tokenizePath(path: string): Array<string | number> | null {
  const tokens: Array<string | number> = []
  const numberPattern = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/
  let index = 0
  while (index < path.length) {
    const rest = path.slice(index)
    const separator = rest.match(/^[\s,]+/)
    if (separator) {
      index += separator[0].length
      continue
    }
    const command = rest[0]
    if (/[a-zA-Z]/.test(command)) {
      if (!(command.toUpperCase() in PATH_ARITY)) return null
      tokens.push(command)
      index += 1
      continue
    }
    const numberMatch = rest.match(numberPattern)
    if (!numberMatch) return null
    const value = Number(numberMatch[0])
    if (!Number.isFinite(value)) return null
    tokens.push(value)
    index += numberMatch[0].length
  }
  return tokens
}

function parsePath(path: string): PathSegment[] | null {
  const tokens = tokenizePath(path)
  if (!tokens || tokens.length === 0) return null
  const segments: PathSegment[] = []
  let index = 0
  let command: string | null = null

  while (index < tokens.length) {
    if (typeof tokens[index] === 'string') command = tokens[index++] as string
    if (!command) return null
    const upper = command.toUpperCase()
    const arity = PATH_ARITY[upper]
    if (arity === undefined) return null
    if (arity === 0) {
      segments.push({ command, values: [] })
      command = null
      continue
    }
    if (index + arity > tokens.length) return null
    const values = tokens.slice(index, index + arity)
    if (values.some((value) => typeof value !== 'number')) return null
    segments.push({ command, values: values as number[] })
    index += arity
    if (upper === 'M') command = command === 'M' ? 'L' : 'l'
  }

  return segments
}

export function arePathDataCompatible(paths: readonly string[]): boolean {
  if (paths.length === 0) return false
  const first = parsePath(paths[0])
  if (!first) return false
  return paths.slice(1).every((path) => {
    const parsed = parsePath(path)
    return parsed !== null
      && parsed.length === first.length
      && first.every((segment, index) => (
        segment.command === parsed[index].command
        && segment.values.length === parsed[index].values.length
      ))
  })
}

function interpolatePath(a: string, b: string, t: number): string {
  const left = parsePath(a)
  const right = parsePath(b)
  if (!left || !right || left.length !== right.length) return a
  if (left.some((segment, index) => (
    segment.command !== right[index].command
    || segment.values.length !== right[index].values.length
  ))) return a

  return left.map((segment, segmentIndex) => {
    const values = segment.values.map((value, valueIndex) => (
      value + (right[segmentIndex].values[valueIndex] - value) * t
    ))
    return values.length === 0
      ? segment.command
      : `${segment.command}${values.map((value) => formatNumber(value)).join(' ')}`
  }).join(' ')
}

export function interpolateValue(
  prop: AnimatableProperty,
  a: KeyframeValue,
  b: KeyframeValue,
  t: number,
): KeyframeValue {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
  if ((prop === 'fillColor' || prop === 'strokeColor') && typeof a === 'string' && typeof b === 'string') {
    const left = parseColor(a)
    const right = parseColor(b)
    if (!left || !right) return a
    return formatColor({
      r: left.r + (right.r - left.r) * t,
      g: left.g + (right.g - left.g) * t,
      b: left.b + (right.b - left.b) * t,
      a: left.a + (right.a - left.a) * t,
    })
  }
  if (prop === 'pathD' && typeof a === 'string' && typeof b === 'string') return interpolatePath(a, b, t)
  return a
}
