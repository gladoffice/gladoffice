// SPDX-License-Identifier: Apache-2.0
// SubRip (.srt) and WebVTT (.vtt): cues with their times and text. Towards SRT the
// header, cue settings, cue identifiers and NOTE, STYLE and REGION blocks are dropped;
// both ways the text keeps its basic tags (<i>, <b>, <u>) and loses the others.

interface Cue {
  start: string
  end: string
  text: string
}

const TIME = String.raw`((?:\d+:)?\d{1,2}:\d{2}[,.]\d{3})`
const TIMING = new RegExp(`^${TIME}\\s*-->\\s*${TIME}`)

function cues(text: string): Cue[] {
  const found: Cue[] = []
  const blocks = text
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.replace(/^\n+|\n+$/g, '').split('\n')
    const at = lines.findIndex((line) => TIMING.test(line.trim()))
    // a block without times: the WEBVTT header, a NOTE, STYLE or REGION block
    if (at < 0 || at > 1) continue
    const [, start, end] = TIMING.exec(lines[at]!.trim())!
    found.push({ start: start!, end: end!, text: lines.slice(at + 1).join('\n') })
  }
  return found
}

/** hh:mm:ss with the given separator before the milliseconds */
function time(value: string, separator: ',' | '.'): string {
  const [clock, millis] = value.split(/[,.]/)
  const parts = clock!.split(':')
  while (parts.length < 3) parts.unshift('00')
  return `${parts.map((part) => part.padStart(2, '0')).join(':')}${separator}${millis}`
}

/** only <i>, <b> and <u>: other tags (voices, classes, fonts, timestamps) are dropped */
function basicTags(text: string): string {
  return text.replace(/<\/?([^\s>/.]*)[^>]*>/g, (tag, name: string) =>
    /^[ibu]$/i.test(name)
      ? tag.replace(
          /<(\/?)([ibu])[^>]*>/i,
          (_, slash, letter) => `<${slash}${letter.toLowerCase()}>`,
        )
      : '',
  )
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ' }

export function srtToVtt(text: string): string {
  const body = cues(text)
    .map((cue) => `${time(cue.start, '.')} --> ${time(cue.end, '.')}\n${basicTags(cue.text)}`)
    .join('\n\n')
  return `WEBVTT\n\n${body}${body ? '\n' : ''}`
}

export function vttToSrt(text: string): string {
  return cues(text)
    .map(
      (cue, index) =>
        `${index + 1}\n${time(cue.start, ',')} --> ${time(cue.end, ',')}\n${basicTags(
          cue.text,
        ).replace(/&(amp|lt|gt|nbsp);/g, (_, name: string) => entities[name]!)}\n`,
    )
    .join('\n')
}
