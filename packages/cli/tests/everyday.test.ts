// SPDX-License-Identifier: Apache-2.0
// The Tools page's functions for outside agents (docs/spec/tools.md, Command line and MCP).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { qrSvg } from '@gladoffice/tools-core/qr'
import { loadPlaces } from '@gladoffice/tools-core/zones'
import { redactArgv } from '../src/cli'
import { EVERYDAY, EVERYDAY_NAMES } from '../src/commands/everyday'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const everyday = async (...argv: string[]) => (await run(['everyday', ...argv, '--json'])).json()
const detail = async (...argv: string[]) => {
  const answer = await everyday(...argv)
  expect(answer.status, JSON.stringify(answer)).toBe('ok')
  return answer.detail
}

describe('gladoffice everyday', () => {
  it('calc is exact, reads the marks of a language and says why it cannot calculate', async () => {
    expect(await detail('calc', '--expression', '0.1+0.2')).toEqual({
      result: '0.3',
      exact: true,
      written: '0.3',
    })
    expect(await detail('calc', '--expression', '-5+1/3')).toMatchObject({ exact: false })
    expect(await detail('calc', '--expression', '1.234,5*2', '--locale', 'de')).toEqual({
      result: '2469',
      exact: true,
      written: '2.469',
    })
    for (const expression of ['1/0', '2+', 'two'])
      expect((await everyday('calc', '--expression', expression)).code).toBe('invalid_argument')
  })

  it('percent knows the sum by the pair of fields', async () => {
    expect(await detail('percent', '--percent', '20', '--whole', '49.90')).toEqual({
      result: '9.98',
      exact: true,
      less: '39.92',
    })
    expect(await detail('percent', '--part', '30', '--whole', '120')).toMatchObject({
      result: '25',
    })
    expect(await detail('percent', '--from', '80', '--to', '92')).toMatchObject({ result: '15' })
    expect((await everyday('percent', '--from', '0', '--to', '92')).code).toBe('out_of_range')
    const three = await everyday('percent', '--from', '1', '--to', '2', '--part', '3')
    expect(three).toMatchObject({
      code: 'invalid_argument',
      detail: { supported: ['percent and whole', 'part and whole', 'from and to'] },
    })
  })

  it('loan works from the amount and from the payment', async () => {
    // 200,000 at 6 % over 30 years is the textbook's 1,199.10 a month
    const terms = ['--rate', '6', '--years', '30']
    expect(await detail('loan', '--amount', '200000', ...terms)).toMatchObject({
      payment: '1199.10',
      months: 360,
    })
    expect(await detail('loan', '--payment', '1000', '--rate', '0', '--months', '12')).toEqual({
      amount: '12000.00',
      payment: '1000.00',
      total: '12000.00',
      interest: '0.00',
      months: 12,
    })
    expect((await everyday('loan', '--amount', '1', '--rate', '6', '--years', '101')).code).toBe(
      'out_of_range',
    )
    expect((await everyday('loan', ...terms)).code).toBe('missing_argument')
  })

  it('units takes names and symbols, and an unknown one names those of its kind', async () => {
    expect(await detail('units', '--value', '5', '--from', 'Miles', '--to', 'km')).toEqual({
      result: '8.04672',
      exact: true,
      from: 'mile',
      to: 'kilometer',
    })
    expect(
      await detail('units', '--value', '-40', '--from', '°F', '--to', 'celsius'),
    ).toMatchObject({ result: '-40' })
    expect(await detail('units', '--value', '6', '--from', 'feet', '--to', 'metres')).toMatchObject(
      { result: '1.8288' },
    )
    expect(await detail('units', '--value', '8', '--from', 'Mbit', '--to', 'MB')).toMatchObject({
      result: '1',
    })
    const unknown = await everyday('units', '--value', '5', '--from', 'mile', '--to', 'kilometr')
    expect(unknown).toMatchObject({
      code: 'invalid_argument',
      suggestion: 'did you mean kilometer?',
    })
    expect(unknown.detail.supported).toContain('kilometer (km)')
    expect(unknown.detail.supported).not.toContain('kilogram (kg)')
    const mixed = await everyday('units', '--value', '5', '--from', 'mile', '--to', 'kg')
    expect(mixed.message).toContain('length')
    expect((await everyday('units', '--value', '-1', '--from', 'K', '--to', 'celsius')).code).toBe(
      'out_of_range',
    )
  })

  it('zones shows a time elsewhere, with the day and a change of clocks close by', async () => {
    const { at, clocks } = await detail(
      ...['zones', '--at', '2027-03-15 20:00', '--from', 'New York'],
      ...['--to', 'London,Asia/Tokyo,India'],
    )
    expect(at).toBe('2027-03-16T00:00:00.000Z')
    expect(clocks.map((c: any) => [c.place, c.date, c.time, c.days_apart])).toEqual([
      ['New York', '2027-03-15', '20:00', 0],
      ['London', '2027-03-16', '00:00', 1],
      ['Tokyo', '2027-03-16', '09:00', 1],
      [expect.any(String), '2027-03-16', '05:30', 1],
    ])
    expect(clocks[0].clock_change).toEqual({
      at: '2027-03-14T07:00:00.000Z',
      from: 'UTC−5',
      to: 'UTC−4',
    })
    expect(clocks[2].clock_change).toBeUndefined()
    // an hour that the clocks skip
    expect(
      (await detail('zones', '--at', '2027-03-14 02:30', '--from', 'New York', '--to', 'UTC')).note,
    ).toContain('skips')
    const taiwan = await detail('zones', '--at', '2027-01-01 00:00', '--to', 'Taipei,Beijing')
    expect(taiwan.clocks.map((c: any) => c.region)).toEqual([undefined, 'Taiwan', 'Mainland China'])
  })

  it('zones refuses an unknown city, a country of many zones and a wrong time', async () => {
    expect((await everyday('zones', '--to', 'Atlantis City')).code).toBe('target_not_found')
    const many = await everyday('zones', '--to', 'Australia')
    expect(many.code).toBe('invalid_argument')
    expect(many.detail.supported.length).toBeGreaterThan(2)
    expect((await everyday('zones', '--at', '25:00', '--to', 'Paris')).code).toBe(
      'invalid_argument',
    )
  })

  it('zones refuses a name that stands for places with different clocks, with one of each', async () => {
    for (const [name, choices] of [
      ['Portugal', ['Lisbon', 'Atlantic/Azores']],
      ['New Zealand', ['Auckland', 'Pacific/Chatham']],
      ['NZ', ['Auckland', 'Pacific/Chatham']],
      ['China', ['Beijing', 'Asia/Urumqi', 'Taipei']],
      ['Antarctica', ['Antarctica/Casey', 'Antarctica/Davis']],
    ] as const) {
      const refused = await everyday('zones', '--to', name)
      expect(refused.code, name).toBe('invalid_argument')
      const places = await loadPlaces('en')
      const zones = (ids: readonly string[]) => ids.map((id) => places.of(id)!.zone)
      expect(zones(refused.detail.supported), name).toEqual(expect.arrayContaining(zones(choices)))
      expect(new Set(zones(refused.detail.supported)).size).toBe(refused.detail.supported.length)
    }
    const usa = await everyday('zones', '--to', 'United States')
    expect(usa.detail.supported.length).toBeGreaterThan(20)
    // one clock, whatever the name
    const one = await detail('zones', '--from', 'Europe/Lisbon', '--to', 'Japan,JP,Cuba,Lisbon')
    expect(one.clocks.map((c: any) => c.zone).slice(1)).toEqual([
      ...['Asia/Tokyo', 'Asia/Tokyo', 'America/Havana', 'Europe/Lisbon'],
    ])
  })

  it('zones calls Macau so', async () => {
    const answer = await everyday('zones', '--from', 'Macao', '--to', 'Macau')
    expect(JSON.stringify(answer)).not.toContain('Macao')
    expect(answer.detail.clocks[0]).toMatchObject({ place: 'Macau', region: 'Macau' })
  })

  it('dates counts, shifts and tells an age', async () => {
    expect(await detail('dates', '--from', '2027-01-01')).toEqual({
      date: '2027-01-01',
      weekday: 'Friday',
      iso_week: 53,
    })
    expect(await detail('dates', '--from', '2027-01-31', '--to', '2027-03-01')).toMatchObject({
      days_in_all: 29,
      months: 1,
      days: 1,
    })
    expect(await detail('dates', '--from', '2027-01-31', '--add', '1 month 2 weeks')).toMatchObject(
      { result: { date: '2027-03-14' } },
    )
    expect(await detail('dates', '--from', '2027-01-01', '--add', '-10')).toMatchObject({
      result: { date: '2026-12-22' },
    })
    expect(await detail('dates', '--birth', '2000-02-29', '--to', '2027-02-28')).toMatchObject({
      years: 26,
      next_birthday: { date: '2027-03-01', age: 27 },
    })
    for (const wrong of [
      ['--from', '2027-02-30'],
      ['--from', '2027-01-01', '--add', 'soon'],
      ['--from', '2027-01-01', '--to', '2027-01-02', '--add', '3'],
      ['--from', '2027-01-01', '--country', 'DE'],
    ])
      expect((await everyday('dates', ...wrong)).code, wrong.join(' ')).toBe('invalid_argument')
    expect((await everyday('dates', '--from', '9999-12-31', '--add', '1')).code).toBe(
      'out_of_range',
    )
  })

  it('working days follow the holidays of a country or state, and the worked weekends', async () => {
    const germany = ['dates', '--working', '--country', 'DE', '--from', '2027-01-01']
    // Bavaria has Epiphany, 6 January 2027, a Wednesday; Germany as a whole does not
    expect(await detail(...germany, '--to', '2027-01-08')).toMatchObject({
      working_days: 5,
      weekend_days: 2,
    })
    const bavaria = await detail(...germany, '--state', 'BY', '--to', '2027-01-08')
    expect(bavaria.working_days).toBe(4)
    expect(bavaria.holidays.map((day: any) => day.date)).toEqual(['2027-01-01', '2027-01-06'])
    expect(await detail(...germany, '--add', '5')).toMatchObject({
      result: { date: '2027-01-08', weekday: 'Friday' },
    })
    // Spring Festival 2027: 5 to 13 February off, Sunday 14 February worked
    expect(
      await detail(
        ...['dates', '--working', '--country', 'CN'],
        ...['--from', '2027-02-04', '--to', '2027-02-15'],
      ),
    ).toMatchObject({ working_days: 3, worked_weekend_days: 1 })
    expect((await everyday(...germany, '--to', '2190-01-01')).code).toBe('out_of_range')
    expect((await everyday('dates', '--working', '--from', 'today', '--add', '1')).code).toBe(
      'missing_argument',
    )
  })

  it('holidays names places as the app does and marks what is not sure', async () => {
    const china = await detail('holidays', '--country', 'Mainland China', '--year', '2027')
    expect(china).toMatchObject({ country: 'CN', name: 'Mainland China', year: 2027 })
    expect(china.worked_weekend_days).toContain('2027-02-14')
    for (const [country, name] of [
      ['TW', 'Taiwan'],
      ['hk', 'Hong Kong'],
      ['Macau', 'Macau'],
    ])
      expect((await detail('holidays', '--country', country!, '--year', '2027')).name).toBe(name)
    const four = await everyday('holidays', '--country', 'China', '--year', '2027')
    expect(four.code).toBe('invalid_argument')
    expect(four.detail.supported).toEqual(
      expect.arrayContaining(['CN (Mainland China)', 'TW (Taiwan)']),
    )
    const later = await detail('holidays', '--country', 'CN', '--year', '2030')
    expect(later.notes.join()).toContain('announced up to 2027')
    const turkey = await detail('holidays', '--country', 'TR', '--year', '2030')
    expect(turkey.holidays.some((day: any) => day.approximate)).toBe(true)
    const australia = await detail('holidays', '--country', 'AU', '--year', '2027')
    expect(australia.notes.join()).toContain('NSW (New South Wales)')
    expect(
      await detail('holidays', '--country', 'AU', '--state', 'queensland', '--year', '2027'),
    ).toMatchObject({ name: 'Queensland, Australia' })
  })

  it('holidays refuses a year without data, an unknown country and an unknown state', async () => {
    const year = await everyday('holidays', '--country', 'DE', '--year', '2150')
    expect(year).toMatchObject({ code: 'out_of_range' })
    expect(year.message).toMatch(/the data has \d{4} to \d{4}/)
    expect((await everyday('holidays', '--country', 'Germny', '--year', '2027')).suggestion).toBe(
      'did you mean Germany (DE)?',
    )
    const state = await everyday(
      ...['holidays', '--country', 'DE', '--state', 'Texas', '--year', '2027'],
    )
    expect(state.code).toBe('target_not_found')
    expect(state.detail.supported).toContain('BY (Bavaria)')
  })

  it('refuses an unknown name or field with the supported ones', async () => {
    expect(await everyday('unit')).toMatchObject({
      code: 'invalid_argument',
      suggestion: 'did you mean units?',
      detail: { supported: EVERYDAY_NAMES },
    })
    expect((await everyday()).code).toBe('missing_argument')
    expect((await everyday('calc', '--expression', '1', '--out', 'a.svg')).code).toBe(
      'invalid_argument',
    )
    expect(await everyday('calc', '--value', '3')).toMatchObject({
      code: 'unknown_field',
      detail: { supported: ['expression', 'locale'] },
    })
    expect((await everyday('calc', '2+3')).code).toBe('invalid_argument')
  })

  it('reads the fields from a JSON file, and not from flags too', async () => {
    const path = join(tempDir(), 'input.json')
    writeFileSync(path, JSON.stringify({ value: 1, from: 'inch', to: 'cm' }))
    expect(await detail('units', '--input', path)).toMatchObject({ result: '2.54' })
    expect((await everyday('units', '--input', path, '--value', '2')).code).toBe('invalid_argument')
    writeFileSync(path, '[1]')
    expect((await everyday('units', '--input', path)).code).toBe('invalid_argument')
    writeFileSync(path, '{')
    expect((await everyday('units', '--input', path)).code).toBe('invalid_json')
  })

  it('takes a JSON number as that number, and refuses one JSON may have rounded', async () => {
    const path = join(tempDir(), 'input.json')
    const given = (name: string, json: string) => {
      writeFileSync(path, json)
      return everyday(name, '--input', path)
    }
    expect((await given('calc', '{"expression":1.234,"locale":"de"}')).detail).toEqual({
      result: '1.234',
      exact: true,
      written: '1,234',
    })
    expect((await given('calc', '{"expression":1e-7}')).detail.result).toBe('0.0000001')
    expect((await given('percent', '{"percent":-12.5,"whole":80}')).detail.result).toBe('-10')
    for (const [name, json] of [
      ['percent', '{"percent":100,"whole":9007199254740993}'],
      ['percent', '{"percent":100,"whole":0.12345678901234567}'],
      ['percent', '{"percent":100,"whole":100000000000000000000001}'],
      ['percent', '{"percent":100,"whole":1e999}'],
      ['calc', '{"expression":9007199254740993}'],
      ['qr_make', '{"text":9007199254740993}'],
    ] as const) {
      const refused = await given(name, json)
      expect(refused, json).toMatchObject({ code: 'invalid_argument' })
      expect(refused.suggestion, json).toMatch(/string/)
    }
    expect(
      (await given('percent', '{"percent":"100","whole":"9007199254740993"}')).detail,
    ).toMatchObject({ result: '9007199254740993', exact: true })
  })
})

describe('QR codes', () => {
  it('qr_make writes a PNG or SVG that qr_read reads back, an address only returned', async () => {
    const dir = tempDir()
    const png = join(dir, 'link.png')
    const text = 'https://bank.example@evil.test/ä'
    const made = await everyday('qr_make', '--text', text, '--out', png)
    expect(made).toMatchObject({ status: 'ok', output_path: png, detail: { format: 'png' } })
    expect(PNG.sync.read(readFileSync(png)).width).toBeGreaterThanOrEqual(1024)
    expect((await detail('qr_read', '--file', png)).codes).toMatchObject([
      { text, kind: 'link', data: { host: 'evil.test' } },
    ])
    expect((await detail('qr_make', '--text', text, '--level', 'h')).svg).toMatch(/^<svg /)
    const svg = join(dir, 'link.svg')
    await detail('qr_make', '--text', text, '--out', svg)
    expect(readFileSync(svg, 'utf8')).toMatch(/^<svg /)
    expect((await everyday('qr_make', '--text', text, '--out', svg)).status).toBe('error')
    expect((await everyday('qr_make', '--text', text, '--out', svg, '--force')).status).toBe('ok')
  })

  it('qr_make writes networks and contacts as phones read them', async () => {
    const png = join(tempDir(), 'wifi.png')
    const wifi = { name: 'Café; 2', password: ' a:b\\c ', hidden: true }
    await detail('qr_make', '--wifi', JSON.stringify(wifi), '--out', png)
    expect((await detail('qr_read', '--file', png)).codes[0]).toMatchObject({
      kind: 'wifi',
      data: { ...wifi, security: 'WPA' },
    })
    const card = join(tempDir(), 'card.png')
    const contact = { firstName: '小明', lastName: '王', phone: '+86 10 1234' }
    await detail('qr_make', '--contact', JSON.stringify(contact), '--out', card)
    expect((await detail('qr_read', '--file', card)).codes[0]).toMatchObject({ kind: 'contact' })
  })

  it('qr_read sees a code drawn on nothing, and says when there is none', async () => {
    const path = join(tempDir(), 'clear.png')
    await detail('qr_make', '--text', 'hello', '--out', path)
    const png = PNG.sync.read(readFileSync(path))
    for (let i = 0; i < png.data.length; i += 4) if (png.data[i]) png.data.fill(0, i, i + 4)
    writeFileSync(path, PNG.sync.write(png))
    expect((await detail('qr_read', '--file', path)).codes).toEqual([
      { text: 'hello', kind: 'text' },
    ])
    png.data.fill(255)
    writeFileSync(path, PNG.sync.write(png))
    expect((await detail('qr_read', '--file', path)).codes).toEqual([])
  })

  it('refuses what a QR code cannot hold, and files outside the allowed folders', async () => {
    const dir = tempDir()
    for (const wrong of [
      ['--text', 'a', '--wifi', '{"name":"x"}'],
      ['--text', 'a', '--level', 'X'],
      ['--text', 'a', '--out', join(dir, 'a.jpg')],
      ['--wifi', '{"name":"x","security":"WPA"}'],
      ['--wifi', '{"name":"x","password":"p","security":"nopass"}'],
      ['--contact', '{}'],
    ])
      expect((await everyday('qr_make', ...wrong)).code, wrong.join(' ')).toBe('invalid_argument')
    expect((await everyday('qr_make', '--wifi', '{"ssid":"x"}')).code).toBe('unknown_field')
    expect((await everyday('qr_make', '--wifi', 'x')).code).toBe('invalid_json')
    expect((await everyday('qr_make', '--text', 'ä'.repeat(1200))).code).toBe('out_of_range')
    expect((await everyday('qr_read', '--file', join(dir, 'none.png'))).code).toBe('file_not_found')

    const env = { ...process.env, GLADOFFICE_ALLOWED_ROOTS: join(dir, 'in') }
    const out = join(dir, 'out.svg')
    const write = ['everyday', 'qr_make', '--text', 'a', '--out', out, '--json']
    expect((await run(write, { env })).json().code).toBe('outside_allowed_roots')
    expect(existsSync(out)).toBe(false)
    await detail('qr_make', '--text', 'a', '--out', out)
    const read = ['everyday', 'qr_read', '--file', out, '--json']
    expect((await run(read, { env })).json().code).toBe('outside_allowed_roots')
  })

  it('qr_make encodes what it is given, and only blank text is none', async () => {
    const svg = async (...argv: string[]) => (await detail('qr_make', ...argv)).svg
    expect(await svg('--text', '  ABC\n')).toBe(qrSvg('  ABC\n', { level: 'M' }))
    const contact = { firstName: ' Ana', phone: '1 ' }
    expect(await svg('--contact', JSON.stringify(contact))).toBe(
      qrSvg(
        'BEGIN:VCARD\r\nVERSION:3.0\r\nN:; Ana;;;\r\nFN: Ana\r\nTEL;TYPE=CELL:1 \r\nEND:VCARD',
        { level: 'M' },
      ),
    )
    for (const blank of [
      ['--text', ' \n'],
      ['--contact', '{"phone":"  "}'],
      ['--wifi', '{"name":" "}'],
      ['--wifi', '{"name":"x","security":"WPA","password":"  "}'],
    ])
      expect((await everyday('qr_make', ...blank)).status, blank.join(' ')).toBe('error')
  })

  it('an error about a network or a contact never says what was given', async () => {
    const path = join(tempDir(), 'input.json')
    writeFileSync(path, '{"wifi":{"name":"Cafe","password":espresso}}')
    for (const argv of [
      ['--input', path],
      ['--wifi', '{"name":"Cafe","password":espresso}'],
      ['--contact', '{"phone":espresso}'],
      ['--wifi', '"espresso"'],
      ['--wifi', '{"name":"Cafe","espresso":1}'],
      ['--wifi', '{"name":"Cafe","security":"espresso"}'],
      ['--wifi', '{"name":"Cafe","password":["espresso"]}'],
      // a shell cuts JSON without quotes around it at its spaces
      ['--wifi', '{name:Cafe,', 'password:espresso}'],
    ]) {
      const refused = await everyday('qr_make', ...argv)
      expect(refused.status).toBe('error')
      expect(JSON.stringify(refused), argv.join(' ')).not.toContain('espresso')
    }
  })

  it('a network password given as a flag is not in the audit log', () => {
    expect(redactArgv(['everyday', 'qr_make', '--wifi', '{"password":"p"}']).join(' ')).toBe(
      'everyday qr_make --wifi ***',
    )
  })
})

describe('everyday through MCP', () => {
  let client: Client
  let ctx: McpContext
  beforeAll(async () => {
    ctx = createContext({ cwd: tempDir(), env: { ...process.env }, log: () => {} })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await (await createMcpServer(ctx)).connect(a)
    client = new Client({ name: 'everyday', version: '0' })
    await client.connect(b)
  })
  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as any

  it('runs every example of the guide, and the guide names the tool', async () => {
    const guide = (await call('guide', { domain: 'everyday' })).content[0].text as string
    expect(guide).not.toContain('gladoffice everyday')
    for (const name of EVERYDAY_NAMES)
      for (const input of EVERYDAY[name].examples) {
        expect(guide).toContain(JSON.stringify({ name, input }))
        if ('file' in input)
          await call('everyday', { name: 'qr_make', input: { text: 'a' }, out: input.file })
        const answer = await call('everyday', { name, input })
        expect(answer.structuredContent, name).toMatchObject({ status: 'ok', tool: 'everyday' })
      }
    const cli = (await run(['guide', 'everyday'])).stdout
    expect(cli).toContain('gladoffice everyday units --value 5 --from mile --to km')
  })

  it('takes JSON values and refuses wrong ones with the field', async () => {
    const answer = await call('everyday', {
      name: 'units',
      input: { value: 100, from: 'km/h', to: 'm/s' },
    })
    expect(answer.structuredContent.detail.exact).toBe(false)
    for (const input of [{ value: [5], from: 'mile', to: 'km' }, { value: {} }]) {
      const wrong = await call('everyday', { name: 'units', input })
      expect(wrong.isError).toBe(true)
      expect(wrong.structuredContent.message).toContain('`value`')
    }
    const odd = await call('everyday', { name: 'units', input: { constructor: 1 } })
    expect(odd.structuredContent.code).toBe('unknown_field')
    const none = await call('everyday', { name: '__proto__', input: {} })
    expect(none.structuredContent.code).toBe('invalid_argument')
  })
})
