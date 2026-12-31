// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const loginCommand: CommandDef = {
  name: 'login',
  summary:
    'Sign in with GitHub or Cloudflare in your browser, once, so that publish and content need no token. Prints the address to open (and GitHub’s code) and waits. Without a service: who is signed in. The sign-in is kept in sign-in.json in the settings folder, not encrypted, readable by you alone; GITHUB_TOKEN and CLOUDFLARE_API_TOKEN win over it. Cloudflare’s sign-in needs a browser on this computer.',
  usage: 'login [github|cloudflare]',
  run: (args, ctx) => import('./login-run').then((m) => m.login(args, ctx)),
}

export const logoutCommand: CommandDef = {
  name: 'logout',
  summary:
    'Remove the sign-in with GitHub or Cloudflare from this computer and tell the service that it has ended (GitHub sends you an e-mail about it).',
  usage: 'logout github|cloudflare',
  run: (args, ctx) => import('./login-run').then((m) => m.logout(args, ctx)),
}
