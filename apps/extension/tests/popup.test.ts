// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-connector.md, Browser path: install flow — what the popup offers.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONNECTOR_URL, SETUP_COMMAND, type HostState } from '../src/browser'
import { popupView } from '../src/popup-view'

const app = join(import.meta.dirname, '..')
const html = readFileSync(join(app, 'src/popup.html'), 'utf8')
/** The opening tag of the element with this id. */
const tag = (id: string) => html.match(new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0]
const attr = (source: string, name: string) =>
  source.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
const view = (host: HostState) => popupView({ host, pages: [], clients: 0 })
const en = JSON.parse(readFileSync(join(app, '_locales/en/messages.json'), 'utf8')) as Record<
  string,
  { message: string }
>

describe('popup', () => {
  it('the popup offers the connector download and the setup command when the host is missing', () => {
    expect(SETUP_COMMAND).toBe('npx gladoffice setup')
    expect(view('missing')).toMatchObject({
      status: 'statusMissing',
      install: 'install',
      retry: false,
    })
    for (const host of ['idle', 'installed', 'connecting', 'connected'] as const)
      expect(view(host).install, host).toBe(false)
    expect(view('failed')).toMatchObject({ install: false, retry: true })
    const section = html.slice(html.indexOf('id="install"'), html.indexOf('</section>'))
    for (const id of ['download', 'command', 'copy', 'retry-install'])
      expect(section, id).toContain(`id="${id}"`)
    // the command is never inside a translated string
    for (const [key, { message }] of Object.entries(en))
      expect(message, key).not.toMatch(/npx|gladoffice setup|mcp install/)
  })

  it('the popup asks to update the connector when it refuses the extension or the version', () => {
    expect(view('forbidden')).toMatchObject({ status: 'statusForbidden', install: 'update' })
    expect(view('outdated')).toMatchObject({ status: 'statusOutdated', install: 'update' })
    for (const key of [
      'statusOutdated',
      'installHeading',
      'installHint',
      'updateHeading',
      'updateHint',
      'download',
      'developerHint',
    ])
      expect(en[key]?.message, key).toBeTruthy()
  })

  it('the popup download opens the connector page in a new tab', () => {
    expect(CONNECTOR_URL).toBe('https://gladoffice.com/connector')
    const link = tag('download')!
    expect(link).toMatch(/^<a\b/)
    // the page sets the address (the store package's HTML names no URL)
    expect(readFileSync(join(app, 'src/popup.ts'), 'utf8')).toContain(
      "$<HTMLAnchorElement>('download').href = CONNECTOR_URL",
    )
    expect(attr(link, 'target')).toBe('_blank')
    expect(attr(link, 'rel')).toBe('noopener noreferrer')
  })
})
