// SPDX-License-Identifier: Apache-2.0
// Whisper's Chinese in one script (docs/spec/stt.md, 1): it mixes simplified and traditional
// characters, so the result is put into the UI's, character by character (OpenCC's tables,
// tools/stt/zh-script.mjs).
import tables from '../data/zh-script.json' with { type: 'json' }

const maps = new Map<boolean, Map<string, string>>()

function mapFor(traditional: boolean): Map<string, string> {
  let map = maps.get(traditional)
  if (!map) {
    const { from, to } = traditional ? tables.traditional : tables.simplified
    map = new Map([...from].map((ch, i) => [ch, to[i]!]))
    maps.set(traditional, map)
  }
  return map
}

const FULL_WIDTH: Record<string, string> = { ',': '，', '!': '！', '?': '？', ':': '：', ';': '；' }

/** the text in one script, and Whisper's ASCII marks after Chinese as Chinese marks */
export function toScript(text: string, traditional: boolean): string {
  const map = mapFor(traditional)
  return text
    .replace(/\p{Script=Han}/gu, (ch) => map.get(ch) ?? ch)
    .replace(/(?<=\p{Script=Han})[,!?:;]/gu, (mark) => FULL_WIDTH[mark]!)
}
