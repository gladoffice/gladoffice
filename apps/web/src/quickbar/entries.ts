// SPDX-License-Identifier: Apache-2.0
// What the desktop app's quick bar lists (docs/spec/desktop.md, Quick bar and file manager
// menus): the conversions the shared table gives the listed files, or every format pair it
// converts, the recent files and a few actions, ranked by the shared search ranking. Pure.
import { normalize, rank } from '@gladoffice/i18n/search-rank'
import { categoryOf, conversions } from '@gladoffice/platform/conversions'
import { canonical } from '@gladoffice/platform/format-categories'
import { choiceFor, extensionOf, startTarget, targetsOf, type Listed } from '../convert-plan'
import { tablePairs } from '../convert-map'
import type { en } from '../settings/locales/en'

export type QuickBarKey = keyof typeof en & `quickbar${string}`

export type Action =
  | { do: 'convert'; ext: string }
  /** asks for files of these extensions, then converts them to `to` */
  | { do: 'pair'; from: string[]; to: string }
  | { do: 'open-given' }
  | { do: 'choose' }
  | { do: 'recent'; id: string }
  | { do: 'open-file' }
  | { do: 'open-app' }

export interface Entry {
  id: string
  label: string
  /** a second, quieter text: "Recent" */
  detail?: string
  action: Action
  /** what else finds it, normalized: the extensions, English words */
  others: string[]
}

export interface RecentFile {
  id: string
  name: string
}

export interface EntryInput {
  files: readonly Listed[]
  recent: readonly RecentFile[]
  query: string
  lang: string
  text: (key: QuickBarKey, params?: Record<string, string | number>) => string
  /** a target's name as Save as type says it (`targetName`) */
  label: (ext: string, files: readonly Listed[]) => string
}

export const MAX_ENTRIES = 8
const NEWEST = 5
/** the picture targets that make a file smaller */
const LOSSY = new Set(['jpg', 'webp', 'avif'])
const SMALLER = ['compress', 'smaller', 'shrink']
const PICTURE_WORDS = ['image', 'images', 'picture', 'pictures', 'photo', 'photos']

const findBy = (...texts: string[]) => texts.map(normalize)

export function quickBarEntries(input: EntryInput): Entry[] {
  const { files, query, text } = input
  const typed = !!query.trim()
  const fixed = files.length ? givenEntries(input) : actionEntries(input, typed)
  if (!typed) return fixed.slice(0, MAX_ENTRIES)
  const all = files.length ? fixed : [...pairEntries(text), ...fixed]
  return rank(all, query, (entry) => ({ name: normalize(entry.label), others: entry.others }), {
    lang: input.lang,
  }).slice(0, MAX_ENTRIES)
}

/** the listed files' targets, the most useful first, then Open and Choose other files */
function givenEntries({ files, text, label }: EntryInput): Entry[] {
  const real = targetsOf(files).filter((ext) =>
    files.some((listed) => {
      const via = choiceFor(listed, ext)?.target.via
      return !!via && via !== 'ui'
    }),
  )
  const start = startTarget(files, real)
  const pictures = files.some((listed) => listed.category === 'images')
  const ordered = start ? [start, ...real.filter((ext) => ext !== start)] : real
  const own = [...new Set(files.map((listed) => extensionOf(listed.file.name)))]
  return [
    ...ordered.map((ext): Entry => ({
      id: `convert:${ext}`,
      label: text('quickbarConvertTo', { format: label(ext, files) }),
      action: { do: 'convert', ext },
      others: findBy(
        ext,
        `convert to ${ext}`,
        ...own.map((source) => `${source} to ${ext}`),
        ...(pictures && LOSSY.has(ext) ? [...SMALLER, ...PICTURE_WORDS] : []),
      ),
    })),
    {
      id: 'open-given',
      label: text('quickbarOpenGiven'),
      action: { do: 'open-given' },
      others: findBy('open'),
    },
    {
      id: 'choose',
      label: text('quickbarChooseOther'),
      action: { do: 'choose' },
      others: findBy('choose files'),
    },
  ]
}

/**
 * recent files in Home's order, newest first (the first five before anything is typed), Choose
 * files, Open a file and Open GladOffice
 */
function actionEntries({ recent, text }: EntryInput, typed: boolean): Entry[] {
  return [
    ...(typed ? recent : recent.slice(0, NEWEST)).map((file): Entry => ({
      id: `recent:${file.id}`,
      label: file.name,
      detail: text('quickbarRecent'),
      action: { do: 'recent', id: file.id },
      others: findBy('recent'),
    })),
    {
      id: 'choose',
      label: text('quickbarChooseFiles'),
      action: { do: 'choose' },
      others: findBy('choose files', 'convert'),
    },
    {
      id: 'open-file',
      label: text('quickbarOpenFile'),
      action: { do: 'open-file' },
      others: findBy('open file'),
    },
    {
      id: 'open-app',
      label: text('quickbarOpenApp'),
      action: { do: 'open-app' },
      others: findBy('open gladoffice'),
    },
  ]
}

/**
 * every format the table opens to each real target it reaches; pictures as one source, made of
 * the picture formats that really reach that target
 */
function pairEntries(text: EntryInput['text']): Entry[] {
  const opened = sources()
  const pairs = new Map<
    string,
    { picture: boolean; from: string; to: string; ext: string; spellings: Set<string> }
  >()
  for (const { from, to, ext } of tablePairs()) {
    const picture = categoryOf(`f.${from}`) === 'images'
    const id = picture ? `pair:images>${to}` : `pair:${from}>${to}`
    const pair = pairs.get(id) ?? { picture, from, to, ext, spellings: new Set<string>() }
    for (const spelling of opened.get(from) ?? [from]) pair.spellings.add(spelling)
    pairs.set(id, pair)
  }
  return [...pairs].map(([id, { picture, from, to, ext, spellings }]): Entry => {
    const TO = to.toUpperCase()
    const names = [...spellings].map((spelling) => `${spelling} to ${to}`)
    return {
      id,
      label: picture
        ? text('quickbarPicturesTo', { to: TO })
        : text('quickbarFromTo', { from: from.toUpperCase(), to: TO }),
      action: { do: 'pair', from: [...spellings], to: ext },
      others: findBy(
        ...names,
        ...(picture ? [...PICTURE_WORDS, ...(LOSSY.has(ext) ? SMALLER : [])] : []),
      ),
    }
  })
}

let opens: Map<string, string[]> | undefined
/** each opened format by its usual spelling, with all its spellings (jpg: jpg, jpeg) */
function sources(): Map<string, string[]> {
  if (opens) return opens
  opens = new Map()
  for (const ext of new Set(conversions.flatMap((entry) => entry.opens))) {
    const key = canonical(ext)
    opens.set(key, [...(opens.get(key) ?? []), ext])
  }
  return opens
}
