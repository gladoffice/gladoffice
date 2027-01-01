// SPDX-License-Identifier: Apache-2.0
// The country or region, and its state, whose public holidays all parts of Dates use: guessed from
// the Region, kept once it is chosen (docs/spec/tools.md, Dates).
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { region } from '@gladoffice/platform/region'
import { holidayCalendar, type HolidayFile } from '@gladoffice/tools-core/holidays'
import { readQuery } from '../address'

const KEY = 'gladoffice.tools.holidays'

const urls = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../../../../packages/tools-core/src/holidays/data/*.json', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
  ).map(([path, url]) => [path.slice(-7, -5), url]),
)
/** every country and region with public holidays in the data */
export const placeCodes = Object.keys(urls)

const loaded = new Map<string, Promise<HolidayFile>>()
function load(code: string): Promise<HolidayFile> {
  let file = loaded.get(code)
  if (!file) {
    file = fetch(urls[code]!).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json() as Promise<HolidayFile>
    })
    // tried anew the next time
    file.catch(() => loaded.delete(code))
    loaded.set(code, file)
  }
  return file
}

/** `AU/NSW` as its two parts, where the data has the country */
function parse(text: string | null): [code: string, state: string] | undefined {
  const [code = '', state = ''] = text?.split('/') ?? []
  return urls[code] ? [code, state] : undefined
}

export class Place {
  code = $state('')
  /** '' for the whole country */
  state = $state('')
  file = $state.raw<HolidayFile>()
  failed = $state(false)
  calendar = $derived(this.file && holidayCalendar(this.file, this.state))

  constructor() {
    const [code, state] = parse(readQuery().get('place')) ??
      parse(readLocalPref(KEY)) ??
      parse(region()) ?? ['US', '']
    this.code = code
    this.state = state
    void this.read()
  }

  async read(): Promise<void> {
    const { code } = this
    this.failed = false
    try {
      const file = await load(code)
      if (this.code !== code) return
      if (!file.parts?.some(({ id }) => id === this.state)) this.state = ''
      this.file = file
    } catch {
      if (this.code === code) this.failed = true
    }
  }

  choose(code: string, state = ''): void {
    if (code !== this.code) this.file = undefined
    this.code = code
    this.state = state
    writeLocalPref(KEY, this.toString())
    void this.read()
  }

  toString(): string {
    return this.state ? `${this.code}/${this.state}` : this.code
  }
}
