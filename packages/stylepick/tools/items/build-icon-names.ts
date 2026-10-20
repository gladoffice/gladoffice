// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/items/build-icon-names.ts — data/items/icon-names.json: Lucide ↔ Phosphor icon
 * names (kebab case, as the editor looks them up), so an icon keeps its meaning when a style
 * switches the icon library. An icon without a match keeps its current icon (§5.7).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { icons } from '@phosphor-icons/core'
import * as lucide from 'lucide'
import { ROOT } from '../lib/data'

/** "ArrowUpRight", "arrow up right" → "arrow-up-right" (the editor's kebab form). */
export const kebab = (name: string) =>
  name
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/ /g, '-')

// Whole-name matches where the two libraries name the same picture differently.
const NAMES: Record<string, string> = {
  search: 'magnifying-glass',
  mail: 'envelope-simple',
  'mail-open': 'envelope-simple-open',
  settings: 'gear',
  'settings-2': 'gear-six',
  menu: 'list',
  'trash-2': 'trash',
  pencil: 'pencil-simple',
  'square-pen': 'note-pencil',
  calendar: 'calendar-blank',
  'calendar-days': 'calendar-dots',
  download: 'download-simple',
  upload: 'upload-simple',
  'share-2': 'share-network',
  unlock: 'lock-open',
  'lock-open': 'lock-open',
  'eye-off': 'eye-slash',
  'bell-off': 'bell-simple-slash',
  bookmark: 'bookmark-simple',
  'dollar-sign': 'currency-dollar',
  'euro-sign': 'currency-eur',
  music: 'music-note',
  video: 'video-camera',
  mic: 'microphone',
  'mic-off': 'microphone-slash',
  wifi: 'wifi-high',
  'wifi-off': 'wifi-slash',
  battery: 'battery-empty',
  'battery-full': 'battery-full',
  'triangle-alert': 'warning',
  'circle-alert': 'warning-circle',
  'circle-help': 'question',
  'message-circle': 'chat-circle',
  'message-square': 'chat-text',
  send: 'paper-plane-tilt',
  award: 'medal',
  building: 'buildings',
  'building-2': 'building-office',
  plane: 'airplane',
  zap: 'lightning',
  flame: 'fire',
  droplet: 'drop',
  smile: 'smiley',
  frown: 'smiley-sad',
  meh: 'smiley-meh',
  laugh: 'smiley-wink',
  'volume-2': 'speaker-high',
  'volume-x': 'speaker-slash',
  'refresh-cw': 'arrows-clockwise',
  'rotate-cw': 'arrow-clockwise',
  'rotate-ccw': 'arrow-counter-clockwise',
  'external-link': 'arrow-square-out',
  'log-out': 'sign-out',
  'log-in': 'sign-in',
  'user-plus': 'user-plus',
  'circle-user': 'user-circle',
  'map-pin': 'map-pin',
  navigation: 'navigation-arrow',
  'shopping-bag': 'handbag',
  'credit-card': 'credit-card',
  'bar-chart': 'chart-bar',
  'chart-column': 'chart-bar',
  'chart-line': 'chart-line',
  'chart-pie': 'chart-pie',
  'trending-up': 'trend-up',
  'trending-down': 'trend-down',
  activity: 'pulse',
  'hard-drive': 'hard-drives',
  server: 'hard-drives',
  smartphone: 'device-mobile',
  tablet: 'device-tablet',
  monitor: 'monitor',
  laptop: 'laptop',
  'file-text': 'file-text',
  files: 'files',
  folder: 'folder-simple',
  'folder-open': 'folder-open',
  paperclip: 'paperclip',
  'graduation-cap': 'graduation-cap',
  'briefcase-business': 'briefcase',
  'utensils-crossed': 'fork-knife',
  utensils: 'fork-knife',
  'party-popper': 'confetti',
  sparkles: 'sparkle',
  wand: 'magic-wand',
  'wand-sparkles': 'magic-wand',
  'circle-check': 'check-circle',
  'circle-x': 'x-circle',
  'circle-plus': 'plus-circle',
  'circle-minus': 'minus-circle',
  'circle-play': 'play-circle',
  'circle-pause': 'pause-circle',
  'square-check': 'check-square',
  'square-x': 'x-square',
  'square-plus': 'plus-square',
}
// First words that differ; the rest of the name is kept (mail-plus → envelope-plus …).
const WORDS: Record<string, string> = {
  mail: 'envelope',
  chevron: 'caret',
  chevrons: 'caret-double',
  message: 'chat',
  mic: 'microphone',
  droplet: 'drop',
  flame: 'fire',
  plane: 'airplane',
  smile: 'smiley',
  volume: 'speaker',
  settings: 'gear',
  'trash-2': 'trash',
}

export function buildIconNames() {
  const phosphor = new Set<string>(icons.map((i) => i.name))
  const lucideNames = Object.keys(lucide)
    .filter((k) => /^[A-Z]/.test(k) && Array.isArray((lucide as Record<string, unknown>)[k]))
    .map(kebab)
    .sort()
  const has = (n: string | undefined) => (n && phosphor.has(n) ? n : undefined)
  // a Lucide name that is the tag of exactly one Phosphor icon names that icon
  const byTag = new Map<string, string[]>()
  for (const i of icons)
    for (const t of i.tags) {
      const k = kebab(t)
      byTag.set(k, [...(byTag.get(k) ?? []), i.name])
    }
  const tagged = (n: string) => {
    const hits = byTag.get(n)
    return hits?.length === 1 ? hits[0] : undefined
  }
  const candidates = (name: string): (string | undefined)[] => {
    const base = name.replace(/-[2-9]$/, '')
    const [first, ...rest] = base.split('-')
    const shape = /^(circle|square)-(.+)$/.exec(base)
    return [
      NAMES[name],
      name,
      NAMES[base],
      base,
      first && WORDS[first] ? [WORDS[first], ...rest].join('-') : undefined,
      shape ? `${shape[2]}-${shape[1]}` : undefined,
      base.endsWith('-off') ? `${base.slice(0, -4)}-slash` : undefined,
      tagged(name),
      tagged(base),
    ]
  }
  const lucideToPhosphor: Record<string, string> = {}
  for (const l of lucideNames) {
    const p = candidates(l).map(has).find(Boolean)
    if (p) lucideToPhosphor[l] = p
  }
  const phosphorToLucide: Record<string, string> = {}
  for (const [l, p] of Object.entries(lucideToPhosphor))
    if (!phosphorToLucide[p] || l === p) phosphorToLucide[p] = l
  return {
    lucideToPhosphor,
    phosphorToLucide,
    unmatched: lucideNames.filter((l) => !lucideToPhosphor[l]).length,
  }
}

if (import.meta.main) {
  const { unmatched, ...names } = buildIconNames()
  writeFileSync(join(ROOT, 'data/items/icon-names.json'), JSON.stringify(names, null, 1) + '\n')
  console.log(
    `mapped ${Object.keys(names.lucideToPhosphor).length} Lucide names; ${unmatched} keep Lucide`,
  )
}
