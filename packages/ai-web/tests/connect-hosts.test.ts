// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The hosts a page of the app may connect to (docs/spec/architecture.md, Connections
// narrowed at startup): one list of provider and timestamp hosts, and the user's own.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ADDED_HOSTS_KEY,
  CONNECT_LOOPBACK,
  connectAllows,
  PROVIDER_API_ORIGINS,
  parseHosts,
  readAddedHosts,
  writeAddedHosts,
} from '../src/connect-hosts'

const here = dirname(fileURLToPath(import.meta.url))
const source = (name: string) => readFileSync(join(here, '../src', name), 'utf8')

afterEach(() => localStorage.clear())

describe('the hosts the app may connect to', () => {
  it('every provider address the app knows is on the list', () => {
    const named = new Set<string>()
    for (const file of ['client.ts', 'provider-test.ts', 'panel.ts', 'settings.ts'])
      for (const [url] of source(file).matchAll(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}/g))
        if (!/example\.(com|test)$/.test(url)) named.add(new URL(url).origin)
    expect(named.size).toBeGreaterThanOrEqual(5)
    for (const origin of named) expect(PROVIDER_API_ORIGINS, origin).toContain(origin)
    // API hosts only: never a provider's web app or user content
    for (const origin of PROVIDER_API_ORIGINS) {
      expect(origin).toMatch(/^https:\/\/(\*\.)?[a-z0-9.-]+$/)
      expect(origin).not.toMatch(/claude\.ai|chatgpt\.com|usercontent/)
    }
    // Alibaba Model Studio: the legacy hosts and the workspace hosts of every region
    for (const host of [
      'https://dashscope.aliyuncs.com',
      'https://dashscope-intl.aliyuncs.com',
      'https://cn-hongkong.dashscope.aliyuncs.com',
      'https://*.maas.aliyuncs.com',
    ])
      expect(PROVIDER_API_ORIGINS).toContain(host)
  })

  it('reads and keeps only valid added hosts', () => {
    expect(readAddedHosts()).toEqual([])
    const { origins, invalid } = parseHosts(
      'api.example.org\nhttps://llm.example.net:8443/v1/chat\n http://localhost:11434 \n' +
        'http://evil.example\njavascript:alert(1)\nhttps://user:pw@x.example\n\napi.example.org',
    )
    expect(origins).toEqual([
      'https://api.example.org',
      'https://llm.example.net:8443',
      'http://localhost:11434',
    ])
    expect(invalid).toEqual(['http://evil.example', 'javascript:alert(1)', 'https://user:pw@x.example'])
    writeAddedHosts(origins)
    expect(readAddedHosts()).toEqual(origins)
    // a stored value that was tampered with is read as nothing it should not be
    localStorage.setItem(ADDED_HOSTS_KEY, JSON.stringify(['https://ok.example', "'unsafe-inline'", 42]))
    expect(readAddedHosts()).toEqual(['https://ok.example'])
    localStorage.setItem(ADDED_HOSTS_KEY, 'not json')
    expect(readAddedHosts()).toEqual([])
    // at most 20
    writeAddedHosts(Array.from({ length: 30 }, (_, i) => `https://h${i}.example`))
    expect(readAddedHosts()).toHaveLength(20)
  })

  it('refuses a bare wildcard and hosts that are not CSP host sources', () => {
    expect(parseHosts('*\nexample.com%3Bscript-src')).toEqual({
      origins: [],
      invalid: ['*', 'example.com%3Bscript-src'],
    })
    // a CSP wildcard of leading labels is still a host source
    expect(parseHosts('*.example.com').origins).toEqual(['https://*.example.com'])
    localStorage.setItem(ADDED_HOSTS_KEY, JSON.stringify(['https://*', 'https://a.com;img-src']))
    expect(readAddedHosts()).toEqual([])
  })

  it('tells whether an address is allowed by a list of sources', () => {
    const sources = ["'self'", 'blob:', 'https://api.openai.com', ...CONNECT_LOOPBACK]
    expect(connectAllows(sources, 'https://api.openai.com/v1/chat/completions')).toBe(true)
    expect(connectAllows(sources, 'http://127.0.0.1:1234/v1')).toBe(true)
    expect(connectAllows(sources, 'http://localhost/v1')).toBe(true)
    expect(connectAllows(sources, 'https://api.groq.com/openai/v1')).toBe(false)
    expect(connectAllows(sources, 'not a url')).toBe(false)
    // a wildcard source matches one or more leading labels, as CSP does, never the bare domain
    const wild = ['https://*.maas.aliyuncs.com']
    expect(connectAllows(wild, 'https://ws1.us-east-1.maas.aliyuncs.com/compatible-mode/v1')).toBe(true)
    expect(connectAllows(wild, 'https://ws1.maas.aliyuncs.com/v1')).toBe(true)
    expect(connectAllows(wild, 'https://maas.aliyuncs.com/v1')).toBe(false)
    expect(connectAllows(wild, 'https://evilmaas.aliyuncs.com/v1')).toBe(false)
    expect(connectAllows(wild, 'http://ws1.maas.aliyuncs.com/v1')).toBe(false)
    expect(connectAllows(wild, 'https://ws1.maas.aliyuncs.com.evil.example/v1')).toBe(false)
  })
})
