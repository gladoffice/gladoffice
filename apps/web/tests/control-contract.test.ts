// SPDX-License-Identifier: Apache-2.0
// The app control's tools as an outside agent sees them through live_connect (`live_<name>`;
// docs/spec/agent-connector.md, Contract snapshot): names, effects and input schemas without
// descriptions, kept in packages/cli/api/live-tools.json beside the CLI's contract.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { definition, TOOLS } from '../src/control-catalog'

const FILE = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'packages',
  'cli',
  'api',
  'live-tools.json',
)

/** JSON with sorted keys and no descriptions, so wording edits change nothing. */
function contractText(value: unknown): string {
  const strip = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(strip)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              // a description is text; a field named description is a schema object
              .filter(
                (k) =>
                  !(k === 'description' && typeof (v as Record<string, unknown>)[k] === 'string'),
              )
              .sort()
              .map((k) => [k, strip((v as Record<string, unknown>)[k])]),
          )
        : v
  return `${JSON.stringify(strip(value), null, 2)}\n`
}

it('the app control tools match api/live-tools.json', () => {
  const tools = Object.fromEntries(
    TOOLS.map((spec) => definition(spec, true)).map(({ name, ...tool }) => [`live_${name}`, tool]),
  )
  const text = contractText({ live_tools: tools })
  if (process.env.GLADOFFICE_API_SNAPSHOT === 'write') writeFileSync(FILE, text)
  expect(
    text === readFileSync(FILE, 'utf8'),
    'the app control tools changed: run `bun run api:snapshot`, then `node tools/api-diff.mjs`',
  ).toBe(true)
})
