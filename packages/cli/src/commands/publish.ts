// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const publishCommand: CommandDef = {
  name: 'publish',
  summary:
    'Put a website design on the web, where anyone can open it: with --cloudflare in your own Cloudflare account, printing its address (https://<name>.<account>.workers.dev), or with --github as a commit in your own repository, from which Cloudflare publishes it once you connect the two. Publishing again sends only the changed files. Uses the sign-in of `gladoffice login`, or a token from the environment, which wins: CLOUDFLARE_API_TOKEN (permissions: Workers Scripts, Edit, and Account Settings, Read) or GITHUB_TOKEN (fine-grained, for that repository: Contents, Read and write; with --actions Workflows too). Needs a local Chrome, Chromium or Edge for the export.',
  usage:
    'publish <file.glad> --cloudflare --name <name> [--account <id>] [--replace] | --github <owner/repository> [--branch <name>] [--folder <path>] [--astro | --hugo] [--actions] [--replace]   (token: CLOUDFLARE_API_TOKEN or GITHUB_TOKEN)',
  options: [
    { name: 'cloudflare', description: 'publish to Cloudflare Workers' },
    {
      name: 'github',
      value: 'owner/repository',
      description: 'commit the website to your GitHub repository',
    },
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
      name: 'branch',
      value: 'name',
      description: 'the branch to commit to (default: the repository’s default branch)',
    },
    {
      name: 'folder',
      value: 'path',
      description: 'the folder in the repository (default: its root)',
    },
    {
      name: 'astro',
      description:
        'commit the Astro project instead of the HTML files; say it each time, or the HTML files take its place',
    },
    { name: 'hugo', description: 'as --astro, the Hugo project' },
    {
      name: 'actions',
      description:
        'add a GitHub Actions workflow that publishes to Cloudflare with the repository’s secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, in place of a Worker named as the repository, with -<folder> for a folder; say it each time, or the workflow is removed',
    },
    {
      name: 'replace',
      description:
        'write over a Worker of that name, or the website of another document in the repository; other files there are never written over',
    },
  ],
  run: (args, ctx) => import('./publish-run').then((m) => m.run(args, ctx)),
}
