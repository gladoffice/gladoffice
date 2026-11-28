// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import MiniSearch from 'minisearch'
import { describe, expect, it, vi } from 'vitest'
import {
  arrivingTemplateSearch,
  buildTemplateSearch,
  foldDiacritics,
  indexTokens,
  lazyTemplateSearch,
  tokenize,
  type StageOffThread,
} from './templateSearch'
import {
  FIELDS,
  Stager,
  stageMessage,
  type StageReply,
  type StageRequest,
  type StagedCjk,
  type StagedWords,
} from './stage'

/** a request's two answers as a staging worker gives them, through copies as messages make them */
const stagedAsWorkers = (request: StageRequest) => {
  const kept = new Map<number, StageRequest>()
  const got: Partial<Record<'words' | 'cjk', unknown>> = {}
  const reply = (answer: StageReply) => Object.assign(got, structuredClone(answer))
  stageMessage(kept, structuredClone({ id: 0, request }), reply)
  stageMessage(kept, { id: 0 }, reply)
  return { words: got.words as StagedWords, cjk: got.cjk as StagedCjk }
}

/**
 * `stageInWorkers` on this thread: each request through copies as messages make them, its
 * two answers as `answer` gives them (staged by default), the requests kept in `requests`
 */
const onThisThread =
  (
    requests: StageRequest[] = [],
    answer: (
      words: StagedWords,
      cjk: StagedCjk,
    ) => {
      words: Promise<StagedWords>
      cjk: Promise<StagedCjk>
    } = (words, cjk) => ({ words: Promise.resolve(words), cjk: Promise.resolve(cjk) }),
  ): StageOffThread =>
  () => ({
    stage(request) {
      requests.push(request)
      const staged = stagedAsWorkers(request)
      const { words, cjk } = answer(staged.words, staged.cjk)
      void cjk.catch(() => undefined)
      return { words, cjk: () => cjk }
    },
    close() {},
  })

/** a promise and its resolve */
const held = <T>() => {
  let release!: (value: T) => void
  const promise = new Promise<T>((resolve) => (release = resolve))
  return { promise, release }
}

describe('tokenize', () => {
  it('folds Latin/Greek/Cyrillic diacritics', () => {
    expect(tokenize('Café Crème Résumé')).toEqual(['cafe', 'creme', 'resume'])
    expect(foldDiacritics('Ελληνικά ёлка')).toBe('Ελληνικα елка')
  })
  it('keeps Indic vowel signs intact', () => {
    expect(tokenize('शादी कार्ड')).toEqual(['शादी', 'कार्ड'])
    expect(tokenize('বিবাহ')).toEqual(['বিবাহ'])
  })
  it('segments Thai into words', () => {
    const t = tokenize('งานแต่งงาน')
    expect(t).toContain('งาน')
    expect(t.join('')).toContain('แต่ง')
  })
  it('keeps the CJK unigram+bigram behaviour', () => {
    expect(tokenize('音乐海报')).toEqual(['音', '音乐', '乐', '乐海', '海', '海报', '报'])
  })
})

describe('indexTokens', () => {
  // docs/spec/editors.md, Templates: a radix node is as wide as the different first
  // characters of its children, so CJK words are coded in 32 characters
  it('codes CJK words in 32 characters, one to one', () => {
    const ranges = [
      [0x3040, 0x30ff],
      [0x3400, 0x4dbf],
      [0x4e00, 0x9fff],
      [0xf900, 0xfaff],
      [0xac00, 0xd7af],
    ]
    const chars = ranges.flatMap(([from, to]) =>
      Array.from({ length: to! - from! + 1 }, (_, i) => String.fromCharCode(from! + i)),
    )
    // every character, alone and in a pair: a two-character run gives both and the pair
    const text = chars.map((c, i) => c + chars[(i * 7919) % chars.length]).join(' ')
    const plain = tokenize(text)
    const coded = indexTokens(text)
    expect(coded).toHaveLength(plain.length)
    const codes = new Map(plain.map((token, i) => [token, coded[i]!]))
    const alphabet = new Set([...codes.values()].flatMap((code) => [...code]))
    expect(alphabet.size).toBeLessThanOrEqual(32)
    expect([...alphabet].every((c) => c >= '\x80' && c <= '\x9f')).toBe(true)
    expect(new Set(codes.values()).size).toBe(codes.size)
    // four characters per CJK character, so prefix weights stay those of the words
    expect([...codes].every(([token, code]) => code.length === 4 * token.length)).toBe(true)
  })
  it('leaves every other word as tokenize has it, without the coding characters', () => {
    const text = 'Café crème \x85poster\x9f шаблон งานแต่งงาน 1920'
    expect(indexTokens(text)).toEqual(tokenize(text))
    expect(tokenize(text)).toContain('poster')
  })
})

describe('buildTemplateSearch without options (embedder contract)', () => {
  it('still finds by name, tag, category and i18n', () => {
    const s = buildTemplateSearch([
      {
        id: 'a',
        name: 'Garden Party',
        category: 'invitation',
        tags: ['floral'],
        width: 1,
        height: 1,
        palette: [],
        i18n: { fr: { name: 'Fête au jardin', tags: ['fleurs', 'été', 'fête'] } },
      },
    ] as never)
    expect(s.search('garden')).toEqual(['a'])
    expect(s.search('fete')).toEqual(['a'])
    expect(s.search('invitation')).toEqual(['a'])
  })
})

describe('lexicon query expansion', () => {
  const metas = [
    {
      id: 'bday',
      name: 'Neon Party',
      category: 'poster',
      tags: ['birthday', 'neon'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'wed',
      name: 'Olive Vows',
      category: 'invitation',
      tags: ['wedding'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'menu',
      name: 'Trattoria',
      category: 'menu',
      tags: ['restaurant'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'letter',
      name: 'Studio Letter',
      category: 'letterhead',
      tags: ['letter'],
      width: 1,
      height: 1,
      palette: [],
    },
  ] as never
  const s = buildTemplateSearch(metas, {
    lexicon: {
      birthday: ['cumpleaños', '誕生日', 'день рождения', 'วันเกิด'],
      wedding: ['hochzeit', 'boda'],
      menu: ['carta'],
      letter: ['carta'],
      poster: ['cartel', '海报'],
    },
    categoryTerms: { poster: ['cartel', '海报'] },
  })
  it('expands single words and multi-word phrases in any script', () => {
    expect(s.search('cumpleaños')).toEqual(['bday'])
    expect(s.search('誕生日')).toEqual(['bday'])
    expect(s.search('день рождения')).toEqual(['bday'])
    expect(s.search('วันเกิด')).toEqual(['bday'])
    expect(s.search('Hochzeit')).toEqual(['wed'])
  })
  it('ORs the senses of an ambiguous word', () => {
    expect(s.search('carta').sort()).toEqual(['letter', 'menu'])
  })
  it('ANDs separate parts of a mixed-language query', () => {
    expect(s.search('海报 cumpleaños')).toEqual(['bday'])
  })
  it('splits unspaced CJK queries into lexicon words', () => {
    expect(s.search('海报誕生日')).toEqual(['bday'])
  })
  it('falls back to OR rather than returning nothing', () => {
    expect(s.search('boda xyzzy')).toEqual(['wed'])
  })
})

describe('typo tolerance and the words of a concept', () => {
  const meta = (id: string, name: string, tags: string[]) => ({
    id,
    name,
    category: 'poster',
    tags,
    width: 1,
    height: 1,
    palette: [],
  })
  const metas = [
    meta('grownup', 'Quiet Elders', ['mature']),
    meta('wild', 'Wild Places', ['nature']),
  ] as never
  // "adult" stands for "mature", which is one edit from "nature"
  const s = buildTemplateSearch(metas, { lexicon: { mature: ['adult'] } })
  it("a concept's words match as written, not within a typo", () => {
    expect(s.search('adult')).toEqual(['grownup'])
    // the typed word keeps its typo tolerance, also when it is a concept
    expect(s.search('natur')).toEqual(['wild'])
    expect(s.search('matur')).toEqual(['grownup'])
    expect(s.search('maturr')).toEqual(['grownup'])
  })
})

describe('category terms', () => {
  it('expand at query time instead of being copied into every document', () => {
    const metas = [
      {
        id: 'deck',
        name: 'Quarterly Review',
        category: 'presentation',
        tags: ['report'],
        width: 1,
        height: 1,
        palette: [],
      },
      {
        id: 'cv',
        name: 'Clean Profile',
        category: 'resume',
        tags: ['minimal'],
        width: 1,
        height: 1,
        palette: [],
      },
    ] as never
    const s = buildTemplateSearch(metas, {
      categoryTerms: { presentation: ['diapositivas', 'スライド'], resume: ['lebenslauf'] },
    })
    expect(s.search('diapositivas')).toEqual(['deck'])
    expect(s.search('スライド')).toEqual(['deck'])
    expect(s.search('lebenslauf minimal')).toEqual(['cv'])
  })
})

describe('lazyTemplateSearch', () => {
  it('indexes in chunks and answers like the sync builder', async () => {
    const metas = Array.from({ length: 450 }, (_, i) => ({
      id: `t${i}`,
      name: i === 321 ? 'Harbour Lights' : `Plain ${i}`,
      category: 'poster',
      tags: ['x'],
      width: 1,
      height: 1,
      palette: [],
    })) as never
    const s = lazyTemplateSearch(metas, { lexicon: { harbour: ['puerto'] } })
    await s.prepare('puerto')
    expect(s.search('puerto')).toEqual(['t321'])
    expect(s.search('harbour lights')).toEqual(
      buildTemplateSearch(metas, { lexicon: { harbour: ['puerto'] } }).search('harbour lights'),
    )
  })

  // docs/spec/editors.md, Templates: a query without CJK is answered by an index without
  // the CJK words, which are half the catalogue's
  describe('CJK words are indexed only for a query that has them', () => {
    const metas = [
      ['harbour', 'Harbour Lights', '港口灯光', ['harbour', 'night']],
      ['market', 'Night Market', '夜市', ['market', 'night', 'food']],
      ['tea', 'Tea House', '茶馆海报', ['tea', 'poster']],
      ['lights', 'Lights Out', 'ライト', ['night', 'poster']],
    ].map(([id, name, zh, tags]) => ({
      id,
      name,
      category: 'poster',
      tags,
      width: 1,
      height: 1,
      palette: [],
      i18n: { zh: { name: zh, tags: [`${zh}标签`] } },
    })) as never
    const resources = { lexicon: { harbour: ['港口', 'puerto'], night: ['夜'] } }
    const queries = ['night', 'harbour', 'puerto', 'nigt', 'lights poster', '港口', '夜', 'tea 茶']
    const full = buildTemplateSearch(metas, resources)

    it('answers every query like the full index', async () => {
      const lazy = lazyTemplateSearch(metas, resources)
      for (const q of queries) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(full.search(q))
        expect(lazy.unknownWords(q), q).toEqual(full.unknownWords(q))
      }
    })

    it('indexes no CJK word for a query without CJK', async () => {
      // the term tree's words, and the CJK characters coded for the index (`codeCjk`)
      const tree = Object.getPrototypeOf(
        (new MiniSearch({ fields: ['x'] }) as never as { _index: object })._index,
      ) as { set: (term: string) => unknown }
      const set = vi.spyOn(tree, 'set')
      const fromCharCode = vi.spyOn(String, 'fromCharCode')
      const coded = () =>
        fromCharCode.mock.calls.filter((codes) => codes.some((c) => c >= 0x80 && c <= 0x9f)).length
      const lazy = lazyTemplateSearch(metas, resources)
      await lazy.prepare('night')
      expect(lazy.search('night')).toEqual(full.search('night'))
      const words = set.mock.calls.map(([term]) => term)
      expect(words).toContain('night')
      expect(words.some((term) => /^[\x80-\x9f]/.test(term))).toBe(false)
      expect(coded()).toBe(0)
      await lazy.prepare('夜')
      expect(lazy.search('夜')).toEqual(full.search('夜'))
      expect(coded()).toBeGreaterThan(0)
      set.mockRestore()
      fromCharCode.mockRestore()
    })

    it('a query with CJK after one without adds only the CJK words', async () => {
      const addDocument = vi.spyOn(
        MiniSearch.prototype as never as { addDocumentId: () => number },
        'addDocumentId',
      )
      const lazy = lazyTemplateSearch(metas, resources)
      await lazy.prepare('night')
      expect(addDocument).toHaveBeenCalledTimes(4)
      for (const q of ['港口', '夜', 'tea 茶', 'ライト', '茶馆海']) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(full.search(q))
        expect(lazy.unknownWords(q), q).toEqual(full.unknownWords(q))
      }
      expect(addDocument).toHaveBeenCalledTimes(4)
      addDocument.mockRestore()
    })

    it('a query searched without prepare is still answered in full', () => {
      const lazy = lazyTemplateSearch(metas, resources)
      expect(lazy.search('港口')).toEqual(full.search('港口'))
      expect(lazy.search('harbour')).toEqual(full.search('harbour'))
    })

    // docs/spec/editors/design.md, Templates › search index: staged in Web Workers
    it('workers stage the words, in parts, and the index answers like the full one', async () => {
      const stage = vi.spyOn(Stager.prototype, 'add')
      const requests: StageRequest[] = []
      const lazy = lazyTemplateSearch(metas, resources, onThisThread(requests))
      for (const q of [...queries, 'ライト']) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(full.search(q))
        expect(lazy.unknownWords(q), q).toEqual(full.unknownWords(q))
      }
      // each document staged once, in its request, and never again by the index itself
      expect(requests).toHaveLength(1)
      expect(stage).toHaveBeenCalledTimes(4)
      stage.mockRestore()
    })

    it('a worker that fails leaves the index to the main thread', async () => {
      const failing = onThisThread([], () => ({
        words: Promise.reject(new Error('no worker')),
        cjk: Promise.reject(new Error('no worker')),
      }))
      const lazy = lazyTemplateSearch(metas, resources, failing)
      for (const q of ['night', '港口']) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(full.search(q))
      }
    })

    it('the CJK words follow when only the words without CJK came from the workers', async () => {
      const wordsOnly = onThisThread([], (words) => ({
        words: Promise.resolve(words),
        cjk: Promise.reject(new Error('no worker')),
      }))
      const lazy = lazyTemplateSearch(metas, resources, wordsOnly)
      for (const q of ['night', '夜', 'tea 茶']) {
        await lazy.prepare(q)
        expect(lazy.search(q), q).toEqual(full.search(q))
      }
    })
  })

  // docs/spec/editors/design.md, Templates › search index: a category at a time, first results early
  describe('a category at a time', () => {
    const categories = ['poster', 'flyer', 'card']
    const metas = [
      ['harbour', 'Harbour Lights', '港口灯光', ['harbour', 'night']],
      ['market', 'Night Market', '夜市', ['market', 'night', 'food']],
      ['tea', 'Tea House', '茶馆海报', ['tea', 'poster']],
      ['lights', 'Lights Out', 'ライト', ['night', 'poster']],
      ['harvest', 'Harvest Night', '丰收之夜', ['harvest', 'night', 'food']],
      ['nights', 'Nights at Sea', '海上之夜', ['sea', 'night']],
    ].map(([id, name, zh, tags], i) => ({
      id,
      name,
      category: categories[i % 3],
      tags,
      width: 1,
      height: 1,
      palette: [],
      styles: i % 2 ? ['watercolor'] : [],
      i18n: { zh: { name: zh, tags: [`${zh}标签`] } },
    })) as never as import('../types').TemplateMeta[]
    // a category's search data: its templates' extras and style words, the shared tables
    const shared = { lexicon: { harbour: ['港口', 'puerto'], night: ['夜'] } }
    const dataOf = (category: string) => ({
      ...shared,
      extras: Object.fromEntries(
        metas
          .filter((meta) => meta.category === category)
          .map((meta) => [
            meta.id,
            { t: [`${meta.id}-tag`], s: meta.styles?.length ? ['Watercolor'] : [] },
          ]),
      ),
      styleWords: { watercolor: 'paint wash' },
    })
    const all = {
      lexicon: shared.lexicon,
      extras: Object.assign({}, ...categories.map((c) => dataOf(c).extras)),
      styleWords: { watercolor: 'paint wash' },
    }
    const full = buildTemplateSearch(metas, all)
    const queries = [
      'night',
      'harbour',
      'puerto',
      'nigt',
      'lights poster',
      '港口',
      '夜',
      'tea 茶',
      'paint',
      'market-tag',
      'watercolor night',
      'ni',
    ]

    it('stages each category as its search data arrives, in any order, and the index answers like the full one', async () => {
      for (const offThread of [onThisThread(), () => null])
        for (const order of [
          [0, 1, 2],
          [2, 0, 1],
          [1, 2, 0],
        ]) {
          const data = categories.map(() => held<object>())
          const lazy = arrivingTemplateSearch(
            metas,
            categories.map((category, i) => ({ category, resources: data[i]!.promise })),
            offThread,
          )
          const ready = lazy.prepare('night')
          for (const i of order) {
            data[i]!.release(dataOf(categories[i]!))
            await new Promise((resolve) => setTimeout(resolve, 0))
          }
          await ready
          for (const q of queries) {
            await lazy.prepare(q)
            expect(lazy.search(q), `${order} ${q}`).toEqual(full.search(q))
            expect(lazy.unknownWords(q), `${order} ${q}`).toEqual(full.unknownWords(q))
          }
        }
    })

    it("sends the workers the templates' text, at most 1,000 templates a request", async () => {
      const many = Array.from({ length: 2800 }, (_, i) => ({
        id: `t${i}`,
        name: `Plain ${i}`,
        category: i % 10 ? 'poster' : 'flyer',
        tags: ['x'],
        width: 1,
        height: 1,
        palette: [],
      })) as never as import('../types').TemplateMeta[]
      const requests: StageRequest[] = []
      const lazy = arrivingTemplateSearch(
        many,
        ['poster', 'flyer'].map((category) => ({ category, resources: Promise.resolve({}) })),
        onThisThread(requests),
      )
      await lazy.prepare('plain')
      // Poster's 2,520 templates in three equal requests, Flyer's 280 in one
      expect(requests.map(({ numbers }) => numbers.length)).toEqual([840, 840, 840, 280])
      for (const { docs, numbers } of requests) {
        expect(Object.keys(docs[0]!).sort()).toEqual(['id', ...FIELDS].sort())
        expect(docs.map(({ id }) => id)).toEqual(numbers.map((n) => many[n]!.id))
        expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
      }
      expect(lazy.search('plain 2799')).toEqual(buildTemplateSearch(many, {}).search('plain 2799'))
    })

    it("a category's search data that fails fails the search", async () => {
      const lazy = arrivingTemplateSearch(
        metas,
        categories.map((category, i) => ({
          category,
          resources:
            i === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(dataOf(category)),
        })),
        () => null,
      )
      await expect(lazy.prepare('night')).rejects.toThrow('offline')
      await expect(lazy.loaded).rejects.toThrow('offline')
    })
  })

  // docs/spec/editors.md, Templates: a query word is looked up once
  it('looks a query word up once and answers the same', async () => {
    const metas = [
      ['harbour', 'Harbour Lights', ['harbour', 'night']],
      ['market', 'Night Market', ['market', 'night', 'food']],
      ['tea', 'Tea House', ['tea', 'poster']],
    ].map(([id, name, tags]) => ({
      id,
      name,
      category: 'poster',
      tags,
      width: 1,
      height: 1,
      palette: [],
    })) as never
    const resources = { lexicon: { harbour: ['puerto'] } }
    // the class of MiniSearch's term tree, whose fuzzyGet finds the words within a typo:
    // called once per word looked up
    const tree = Object.getPrototypeOf(
      (new MiniSearch({ fields: ['x'] }) as never as { _index: object })._index,
    ) as { fuzzyGet: () => unknown }
    const fuzzyGet = vi.spyOn(tree, 'fuzzyGet')
    const queries = ['harbor', 'nigt market', 'harbor lights', 'nigt', 'teas house']
    const lazy = lazyTemplateSearch(metas, resources)
    await lazy.prepare('x')
    const first = queries.map((q) => lazy.search(q))
    const looked = fuzzyGet.mock.calls.length
    expect(looked).toBeGreaterThan(0)
    expect(queries.map((q) => lazy.search(q))).toEqual(first)
    expect(fuzzyGet.mock.calls.length).toBe(looked)
    // 'harbor' and 'nigt' are looked up once though two queries have each
    const words = fuzzyGet.mock.calls.map((call) => (call as unknown[])[0])
    expect(words.filter((w) => w === 'harbor')).toHaveLength(1)
    expect(first).toEqual(queries.map((q) => buildTemplateSearch(metas, resources).search(q)))
    expect(first[0]).toEqual(['harbour'])
    fuzzyGet.mockRestore()
  })

  // docs/spec/editors.md, Templates: a word without CJK looks for its typos among the words without CJK
  it('looks for typos without walking the CJK words', () => {
    const metas = [
      { id: 'tea', name: 'Tea House', i18n: { zh: { name: '茶馆海报' } } },
      { id: 'market', name: 'Night Market', i18n: { ja: { name: '夜市' } } },
    ].map((m) => ({
      ...m,
      category: 'poster',
      tags: [],
      width: 1,
      height: 1,
      palette: [],
    })) as never
    const tree = Object.getPrototypeOf(
      (new MiniSearch({ fields: ['x'] }) as never as { _index: object })._index,
    ) as { fuzzyGet: () => unknown }
    const fuzzyGet = vi.spyOn(tree, 'fuzzyGet')
    const search = buildTemplateSearch(metas, { lexicon: {} })
    expect(search.search('hous')).toEqual(['tea'])
    expect(search.search('茶馆')).toEqual(['tea'])
    const walked = fuzzyGet.mock.contexts as { _tree: Map<string, unknown> }[]
    expect(walked.length).toBeGreaterThan(0)
    for (const t of walked)
      expect([...t._tree.keys()].some((edge) => /^[\x80-\x9f]/.test(edge))).toBe(false)
    fuzzyGet.mockRestore()
  })
})

describe('natural-language queries', () => {
  const metas = [
    {
      id: 'bakery',
      name: 'Crumb & Co',
      category: 'flyer',
      tags: ['bakery', 'bread'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'concert',
      name: 'Night Set',
      category: 'poster',
      tags: ['concert', 'music'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'teacher',
      name: 'Ms Alvarez',
      category: 'resume',
      tags: ['teacher', 'education'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'shop',
      name: 'Atelier Sale',
      category: 'flyer',
      tags: ['sale', 'shop'],
      width: 1,
      height: 1,
      palette: [],
    },
    {
      id: 'alpha',
      name: 'Alpha Dental',
      category: 'flyer',
      tags: ['dental', 'a'],
      width: 1,
      height: 1,
      palette: [],
    },
  ] as never
  const s = buildTemplateSearch(metas, { lexicon: { bakery: ['panadería'], flyer: ['volante'] } })
  it('ignores function words instead of requiring them', () => {
    expect(s.search('flyer for a bakery')).toEqual(['bakery'])
    expect(s.search('resume for a teacher')).toEqual(['teacher'])
    expect(s.search('volante de panadería')).toEqual(['bakery'])
  })
  it('keeps the named category when no template matches every word', () => {
    const subjectElsewhere = [
      {
        id: 'video',
        name: 'Bakery New Year',
        category: 'mobile-video',
        tags: ['bakery', 'honey'],
        width: 1,
        height: 1,
        palette: [],
      },
      {
        id: 'tango',
        name: 'Tango Night',
        category: 'flyer',
        tags: ['tango'],
        width: 1,
        height: 1,
        palette: [],
      },
    ] as never
    const search = buildTemplateSearch(subjectElsewhere, {
      categoryTerms: { flyer: ['volante'], 'mobile-video': ['reel'] },
    })
    expect(search.search('flyer for a bakery')[0]).toBe('tango')
    expect(search.search('volante de bakery')[0]).toBe('tango')
  })
  it('falls back to all-but-one words, not to any single word', () => {
    expect(s.search('bakery flyer zzzz')).toEqual(['bakery'])
  })
  it('does not prefix-match one- or two-letter words', () => {
    expect(s.search('cr')).toEqual([]) // would prefix-match "Crumb"
    expect(s.search('cru')).toEqual(['bakery'])
  })
})

describe('style words', () => {
  const tpl = (id: string, category: string, tags: string[]) => ({
    id,
    name: id,
    category,
    tags,
    width: 1,
    height: 1,
    palette: [],
  })
  const metas = [
    tpl('wc-wedding', 'card', ['wedding']),
    tpl('blue-wedding', 'website', ['wedding', 'blue']),
    tpl('wc-blue', 'poster', ['blue']),
    tpl('wc-sea', 'flyer', ['sea']),
    tpl('sea-invite', 'invitation', ['sea']),
  ] as never
  const s = buildTemplateSearch(metas, {
    extras: {
      'wc-wedding': { s: ['Transparent watercolor'] },
      'wc-blue': { s: ['Transparent watercolor'] },
      'wc-sea': { s: ['Transparent watercolor'] },
    },
    // "watercolor" also names a narrower style concept; "weddings" is a style no template has
    lexicon: {
      watercolor: ['水彩'],
      'transparent watercolor': ['水彩'],
      wedding: ['婚礼'],
      weddings: ['婚礼'],
      blue: ['蓝色'],
      sea: ['海'],
    },
    categoryTerms: { invitation: ['邀请'], card: ['贺卡'], poster: ['海报'] },
  })
  it('the results missing one word never miss a style word', () => {
    const hits = s.search('蓝色水彩婚礼')
    expect(hits.sort()).toEqual(['wc-blue', 'wc-wedding'])
  })
  it('keep the style and drop the category when nothing in it has the style', () => {
    expect(s.search('水彩 海 邀请')).toEqual(['wc-sea'])
    expect(s.search('水彩 邀请').sort()).toEqual(['wc-blue', 'wc-sea', 'wc-wedding'])
  })
  it('keep only the style words when nothing else matches with them', () => {
    expect(s.search('水彩 zzzz qqqq').sort()).toEqual(['wc-blue', 'wc-sea', 'wc-wedding'])
  })
  it('a profession style names a subject, never a condition', () => {
    const shop = buildTemplateSearch(
      [
        { ...tpl('bakery-card', 'card', ['bakery']), styles: ['prof-bakery'] },
        tpl('sea-flyer', 'flyer', ['sea']),
      ] as never,
      { extras: { 'bakery-card': { s: ['Bakery'] } }, categoryTerms: { flyer: ['volante'] } },
    )
    // no bakery flyer: flyers and bakery templates take turns, as for any subject
    expect(shop.search('flyer for a bakery').sort()).toEqual(['bakery-card', 'sea-flyer'])
  })
})

describe('query expansion', () => {
  it('a word for a concept and a narrower one keeps the general concept first', () => {
    const tpl = (id: string, tags: string[]) => ({
      id,
      name: id,
      category: 'poster',
      tags,
      width: 1,
      height: 1,
      palette: [],
    })
    const s = buildTemplateSearch(
      [
        tpl('vase', ['porcelain']),
        tpl('plate', ['blue', 'white', 'porcelain', 'and']),
        tpl('mug', ['blue', 'white']),
      ],
      {
        lexicon: {
          porcelain: ['เครื่องลายคราม'],
          'blue-and-white porcelain': ['เครื่องลายคราม'],
        },
      },
    )
    const hits = s.search('เครื่องลายคราม')
    expect(hits.slice(0, 2).sort()).toEqual(['plate', 'vase'])
    expect(hits).not.toContain('mug')
  })
})

// docs/spec/template-semantics.md, Uses and Styles and looks (owner decision, 2026-11-09)
describe('uses and style words', () => {
  const tpl = (id: string, extra: object = {}) => ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    ...extra,
  })
  it("a use case's name ranks its templates like a tag, above a description", () => {
    const s = buildTemplateSearch(
      [
        tpl('described'),
        tpl('used', { uses: ['bakery'] }),
        tpl('tagged', { tags: ['bakery'] }),
      ] as never,
      {
        extras: { described: { d: ['a bakery'] }, used: { u: ['Bakery'] } },
        lexicon: { bakery: ['bäckerei', '面包店'] },
      },
    )
    const hits = s.search('bakery')
    expect(hits.slice(0, 2).sort()).toEqual(['tagged', 'used'])
    expect(hits[2]).toBe('described')
    // the use case's name in another language, through the lexicon
    for (const q of ['Bäckerei', '面包店'])
      expect(s.search(q).slice(0, 2).sort(), q).toEqual(['tagged', 'used'])
  })
  it("a style's keywords find its templates below a template that names the word", () => {
    const s = buildTemplateSearch(
      [
        tpl('rage', { styles: ['rage-comic'] }),
        tpl('joke', { tags: ['funny'] }),
        tpl('plain'),
      ] as never,
      {
        extras: { rage: { s: ['Rage comic'] } },
        styleWords: { 'rage-comic': 'rage face funny face comic meme face' },
        lexicon: { funny: ['搞笑'] },
      },
    )
    expect(s.search('funny')).toEqual(['joke', 'rage'])
    expect(s.search('搞笑')).toEqual(['joke', 'rage'])
    expect(s.search('meme')).toEqual(['rage'])
  })
  it("a word naming a style never matches another style's keywords", () => {
    const s = buildTemplateSearch(
      [
        tpl('wc', { styles: ['watercolor'], tags: ['flower'] }),
        tpl('plant', { styles: ['botanical'], tags: ['flower'] }),
      ] as never,
      {
        extras: { wc: { s: ['Watercolor'] }, plant: { s: ['Botanical'] } },
        styleWords: { botanical: 'botanical watercolor\nspecimen plate' },
        lexicon: { watercolor: ['水彩'], flower: ['花'] },
      },
    )
    expect(s.search('水彩 花')).toEqual(['wc'])
    expect(s.search('watercolor')).toEqual(['wc'])
    // a word that names no style still finds the keywords
    expect(s.search('specimen')).toEqual(['plant'])
  })
})
