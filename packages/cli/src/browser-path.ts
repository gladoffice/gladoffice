// SPDX-License-Identifier: Apache-2.0
// Where a local Chrome, Chromium or Edge is: light enough for `--version` and the MCP
// initialize, which report whether one was found (api-version.ts).
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** Where Chrome, Chromium and Edge usually live; `CHROME_PATH` comes first. */
export function browserCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const own = env.CHROME_PATH ? [env.CHROME_PATH] : []
  if (platform === 'darwin')
    return [
      ...own,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ]
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(
      (root): root is string => !!root,
    )
    return [
      ...own,
      ...roots.flatMap((root) => [
        join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]),
    ]
  }
  return [
    ...own,
    ...[
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge',
    ].flatMap((name) => [`/usr/bin/${name}`, `/usr/local/bin/${name}`, `/snap/bin/${name}`]),
  ]
}

let missingNamed = false

export function findBrowser(env: NodeJS.ProcessEnv = process.env): string | null {
  // a mistyped path would otherwise run another browser, or none, without a word
  if (env.CHROME_PATH && !missingNamed && !existsSync(env.CHROME_PATH)) {
    missingNamed = true
    process.stderr.write(
      `gladoffice: CHROME_PATH ${env.CHROME_PATH} does not exist; looking in the usual places\n`,
    )
  }
  return browserCandidates(env).find((path) => existsSync(path)) ?? null
}
