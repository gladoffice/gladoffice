// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const publishCommand: CommandDef = {
  name: 'publish',
  summary:
    'Put a website design on the web in your own Cloudflare account, where anyone can open it, and print its address (https://<name>.<account>.workers.dev). Publishing again sends only the changed files. Reads the API token from the environment variable CLOUDFLARE_API_TOKEN (permissions: Workers Scripts, Edit, and Account Settings, Read) and needs a local Chrome, Chromium or Edge for the export.',
  usage:
    'publish <file.glad> --cloudflare --name <name> [--account <id>] [--replace]   (token: CLOUDFLARE_API_TOKEN)',
  options: [
    { name: 'cloudflare', description: 'publish to Cloudflare Workers, the one host there is' },
    {
      name: 'name',
      value: 'name',
      description:
        'the first part of the address: a-z, 0-9 and hyphens; may be left out once the file was published',
    },
    {
      name: 'account',
      value: 'id',
      description: 'the Cloudflare account, when the token reaches several',
    },
    {
      name: 'replace',
      description: 'write over a Worker of that name which this file did not publish',
    },
  ],
  run: (args, ctx) => import('./publish-run').then((m) => m.run(args, ctx)),
}
