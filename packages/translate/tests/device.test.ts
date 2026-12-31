// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-offline.md: the device in the provider's place, with a stand-in for the engine.
import {
  translateTexts,
  type TextRun,
  type TranslatableText,
} from '@gladoffice/i18n/translate-texts'
import { expect, it, vi } from 'vitest'
import { listedModels, routeOf, type OfflineRequest } from '../src/api'
import { couldBe, detectLanguage } from '../src/detect'
import { deviceTranslator } from '../src/device'
import { sentences } from '../src/sentences'

const upper = async ({ texts }: OfflineRequest) =>
  texts.map(({ text }) => text.replace(/[^<>]+(?![^<]*>)/g, (words) => words.toUpperCase()))
const text = (id: string, marked: string, runs: readonly TextRun[] = [{ text: marked }]) =>
  ({ id, place: 'text', text: marked, runs }) as TranslatableText

it('two languages without a model of their own go by way of English', () => {
  expect(routeOf('fr', 'en')).toEqual(['fr-en'])
  expect(routeOf('en', 'zh-TW')).toEqual(['en-zh-TW'])
  expect(routeOf('zh', 'fr')).toEqual(['zh-en', 'en-fr'])
  expect(routeOf('fr', 'fr')).toBeNull()
  expect(routeOf('zh', 'zh-TW')).toBeNull()
})

it('a document is translated with its marks, and what is in the wanted language stays', async () => {
  const translate = vi.fn(upper)
  const done = await translateTexts(
    [
      text('a', '<1>Der </1><2>Bericht</2>', [{ text: 'Der ' }, { text: 'Bericht' }]),
      text('b', 'This is the report of the year and it was written for you.'),
      text('c', 'Hallo Welt'),
    ],
    { lang: 'en', translate: deviceTranslator({ translate }, 'de') },
  )
  expect(done.failed).toEqual([])
  expect(done.texts).toEqual({
    a: '<1>DER </1><2>BERICHT</2>',
    b: 'This is the report of the year and it was written for you.',
    c: 'HALLO WELT',
  })
  expect(translate.mock.calls[0]![0].route).toEqual(['de-en'])
})

it('a text whose link lost its words is translated format by format', async () => {
  const runs = [{ text: 'See ' }, { text: 'our site', link: true }, { text: ' now.' }]
  const translate = vi.fn(async (request: OfflineRequest) =>
    request.texts.some(({ html }) => html)
      ? request.texts.map(() => '<b i="1">VOIR NOTRE SITE</b><b i="3"> MAINTENANT.</b>')
      : upper(request),
  )
  const done = await translateTexts([text('a', '<1>See </1><2>our site</2><3> now.</3>', runs)], {
    lang: 'fr',
    translate: deviceTranslator({ translate }, 'en'),
  })
  expect(done).toEqual({ texts: { a: '<1>SEE </1><2>OUR SITE</2><3> NOW.</3>' }, failed: [] })
  expect(translate).toHaveBeenCalledTimes(2)
})

it('a Japanese heading in Chinese characters alone is translated into Chinese', async () => {
  const translate = vi.fn(async () => ['会社案内です'])
  const ask = deviceTranslator({ translate }, 'ja')
  const texts = await ask([{ id: 'a', text: '会社概要説明' }], { lang: 'zh' })
  expect(texts.get('a')).toBe('会社案内です')
  expect(detectLanguage('这个报告为客户')).toEqual({ lang: 'zh', sure: true })
})

it('a paragraph in a script of neither language is kept and listed', async () => {
  const translate = vi.fn(upper)
  const done = await translateTexts(
    [text('a', 'Der Bericht'), text('b', '公司的季度报告 ABC'), text('c', 'Отчёт для клиентов')],
    { lang: 'fr', translate: deviceTranslator({ translate }, 'de') },
  )
  expect(done.texts).toEqual({ a: 'DER BERICHT' })
  expect(done.failed.map(({ id }) => id)).toEqual(['b', 'c'])
  expect(translate.mock.calls.flatMap(([{ texts }]) => texts.map((each) => each.text))).toEqual([
    'Der Bericht',
  ])
  expect(couldBe('使用 Microsoft Office 365', 'zh')).toBe(true)
  expect(couldBe('Executive Summary', 'zh')).toBe(false)
  expect(couldBe('会社概要', 'ja')).toBe(true)
})

it('words in the script of the wanted language alone stay, and are not listed', async () => {
  const translate = vi.fn(upper)
  const done = await translateTexts([text('a', 'Executive Summary')], {
    lang: 'en',
    translate: deviceTranslator({ translate }, 'zh'),
  })
  expect(done).toEqual({ texts: { a: 'Executive Summary' }, failed: [] })
  expect(translate).not.toHaveBeenCalled()
})

it('a word joined to a code, an illness, a quarter and a year are translated', async () => {
  const answers: Record<string, string> = {
    'COVID-19-Pandemie': 'COVID-19 pandemic',
    'Die COVID-19-Pandemie ist vorbei.': 'The COVID-19 pandemic is over.',
    'COVID-19': '新冠',
    'Unsere ISO-9001-Zertifizierung gilt weiter.': 'Our ISO 9001 certification remains valid.',
    'Bericht Q3-2026 und FY2026': 'Report for the third quarter and the financial year',
  }
  const translate = async ({ texts }: OfflineRequest) => texts.map((each) => answers[each.text]!)
  const ask = deviceTranslator({ translate }, 'de')
  for (const [words, answer] of Object.entries(answers))
    expect((await ask([{ id: words, text: words }], { lang: 'en' })).get(words)).toBe(answer)
})

it('a line break ends an address', async () => {
  const marked = '<1>info@firma.de</1><2/><3>Telefon</3>'
  const translate = async () => ['<b i="1">info@firma.de</b><img i="2"><b i="3">Phone</b>']
  const ask = deviceTranslator({ translate }, 'de')
  expect((await ask([{ id: 'a', text: marked }], { lang: 'en' })).get('a')).toBe(
    '<1>info@firma.de</1><2/><3>Phone</3>',
  )
})

it('an address, a field or a code alone stays as it is', async () => {
  const translate = vi.fn(upper)
  const alone = ['https://gladoffice.com/a?b=1', 'info@gladoffice.com', '{{name}}', 'AB-1234, 2026']
  const done = await translateTexts(
    alone.map((each, i) => text(String(i), each)),
    { lang: 'fr', translate: deviceTranslator({ translate }, 'en') },
  )
  expect(Object.values(done.texts)).toEqual(alone)
  expect(done.failed).toEqual([])
  expect(translate).not.toHaveBeenCalled()
})

it('a sentence whose address, field or code was spoiled is kept and listed', async () => {
  const translate = async ({ texts }: OfflineRequest) =>
    texts.map(({ text: words }) =>
      words.replace('{{name}}', '{{nom}}').replace('.com', '. com').replace('XM4', 'XM 4'),
    )
  const done = await translateTexts(
    [
      text('field', 'Dear {{name}}, thank you.'),
      text('address', 'See https://gladoffice.com.'),
      text('code', 'The WH-1000XM4 is here.'),
      text('kept', 'Write to {{team}} about AB-1234 in Q3.'),
    ],
    { lang: 'fr', translate: deviceTranslator({ translate }, 'en') },
  )
  expect(done.failed.map(({ id }) => id)).toEqual(['field', 'address', 'code'])
  expect(Object.keys(done.texts)).toEqual(['kept'])
})

it('the languages offered are those whose models the build lists', () => {
  const list = {
    'translate/engine.wasm': [],
    'translate/en-zh/model.bin': [],
    'translate/en-zh/lex.bin': [],
    'translate/zh-en/model.bin': [],
    'stt/base/encoder.onnx': [],
  }
  expect(listedModels(list)).toEqual(['en-zh', 'zh-en'])
})

it('Chinese gets its own punctuation, numbers and Latin words keep theirs', async () => {
  const translate = async () => ['增长了12.5%,请看: A, B 10:30!', '增长了12.5%', '请看']
  const ask = deviceTranslator({ translate }, 'en')
  const texts = await ask([{ id: 'a', text: '<1>x</1><2>y</2>' }], { lang: 'zh' })
  expect(texts.get('a')).toBe('<1>增长了12.5%</1>，<2>请看</2>：A, B 10:30!')
})

it('the language of a text is told by its script and its small words', () => {
  const of = (words: string) => detectLanguage(words)?.lang
  expect(of('The report of the year is ready for you')).toBe('en')
  expect(of('Le rapport de la société est prêt pour les clients')).toBe('fr')
  expect(of('Der Bericht ist für die Kunden und das Team')).toBe('de')
  expect(of('El informe de la empresa y los clientes para el año')).toBe('es')
  expect(of('O relatório da empresa não é para os clientes')).toBe('pt')
  expect(of('Il rapporto della società è per gli clienti che sono')).toBe('it')
  expect(of('Het rapport van de klanten is niet voor een jaar')).toBe('nl')
  expect(of('Raport jest dla klientów i nie ma się z tym do czynienia')).toBe('pl')
  expect(of('Zpráva je pro zákazníky, která se na rok nebo podle')).toBe('cs')
  expect(of('Báo cáo của công ty là cho khách hàng và người')).toBe('vi')
  expect(of('Laporan ini adalah untuk pelanggan karena bisa')).toBe('id')
  expect(of('Laporan ini ialah untuk pelanggan kerana boleh')).toBe('ms')
  expect(of('報告書は顧客のために作成')).toBe('ja')
  expect(of('这个报告为客户')).toBe('zh')
  expect(of('這個報告為客戶')).toBe('zh-TW')
  expect(of('보고서는 고객을 위해')).toBe('ko')
  expect(of('Отчёт для клиентов')).toBe('ru')
  expect(of('Q3 2026')).toBeUndefined()
  expect(detectLanguage('2026: 42 %')).toBeNull()
})

it('a sentence does not end after a title or an abbreviation', () => {
  const cut = (lang: string, words: string) => sentences(lang, words).map((s) => s.segment.trim())
  expect(cut('en', 'Dr. Smith met Mr. Jones. They spoke.')).toEqual([
    'Dr. Smith met Mr. Jones.',
    'They spoke.',
  ])
  expect(cut('de', 'Obst, z. B. Äpfel. Und mehr.')).toEqual(['Obst, z. B. Äpfel.', 'Und mehr.'])
  expect(cut('zh', '你好。再见。')).toEqual(['你好。', '再见。'])
})
