// SPDX-License-Identifier: Apache-2.0
// Minimal DeepSeek streaming chat client. The key is read into memory only: never print,
// log or copy it. DEEPSEEK_KEY_FILE overrides the default key file.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const MODEL = 'deepseek-v4-pro'
let key

export async function chat(body, { timeoutMs = 25 * 60 * 1000 } = {}) {
  key ??= readFileSync(
    process.env.DEEPSEEK_KEY_FILE || join(homedir(), '.config/gladoffice/deepseek.key'),
    'utf8',
  ).trim()
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: MODEL,
        stream: true,
        stream_options: { include_usage: true },
        ...body,
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`)
    let content = '',
      reasoning = '',
      usage = null,
      finish = null
    const dec = new TextDecoder()
    let buf = ''
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') continue
        const j = JSON.parse(data)
        if (j.usage) usage = j.usage
        const c = j.choices?.[0]
        if (!c) continue
        if (c.finish_reason) finish = c.finish_reason
        const d = c.delta || {}
        if (d.content) content += d.content
        if (d.reasoning_content) reasoning += d.reasoning_content
      }
    }
    return { content, reasoning, usage, finish }
  } finally {
    clearTimeout(t)
  }
}
