// SPDX-License-Identifier: Apache-2.0
/**
 * The workers' Vitest config: the checked checkout's own config of the app (RT_REPO, RT_APP),
 * which gives the jsdom or Node environment, the aliases and the setup files of that app,
 * with the harness's folder allowed to the dev server when it lies outside that checkout.
 */
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mergeConfig } from 'vitest/config'

const repo = process.env.RT_REPO
const app = process.env.RT_APP
const own = resolve(import.meta.dirname, '../../..')
const loaded = (await import(pathToFileURL(join(repo, app, 'vitest.config.ts')).href)).default
const base =
  typeof loaded === 'function' ? await loaded({ command: 'serve', mode: 'test' }) : loaded

export default mergeConfig(base, {
  root: join(repo, app),
  server: { fs: { allow: [repo, own] } },
})
