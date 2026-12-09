// SPDX-License-Identifier: Apache-2.0
// The launch smoke test's arguments (scripts/smoke.mjs; docs/spec/desktop.md, Acceptance),
// apart from the script so a test can read them without starting the app.

export function smokeArgs(args) {
  const at = args.indexOf('--port')
  const port = at === -1 ? 4350 : Number(args[at + 1])
  if (!Number.isInteger(port) || port <= 0)
    throw new Error(`--port needs a port number: ${args[at + 1]}`)
  const app = args.find((arg, index) => !arg.startsWith('--') && (at === -1 || index !== at + 1))
  return { app, port }
}
