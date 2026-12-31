// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const contentCommand: CommandDef = {
  name: 'content',
  summary:
    'The articles of a website in your GitHub repository, as its .pages.yml (the format of Pages CMS) describes them: list the collections or the entries of one, read an entry, or write one as a commit. A written file keeps everything the values do not name, byte for byte. Reads the token from the environment: GITHUB_TOKEN (fine-grained, for that repository: Contents, Read and write).',
  usage:
    'content list <owner/repository> [--collection <name>] [--search <words>] | read <owner/repository> <path> | write <owner/repository> [<path>] --values <file|-> [--collection <name>] [--base <sha>] [--message <text>] [--dry-run]   (all: [--branch <name>]; token: GITHUB_TOKEN)',
  options: [
    { name: 'branch', value: 'name', description: 'the branch (default: the repository’s own)' },
    {
      name: 'collection',
      value: 'name',
      description:
        'list: the entries of this collection; write: where a new entry goes that has no path, named as the collection says',
    },
    { name: 'search', value: 'words', description: 'list: only entries that have every word' },
    {
      name: 'values',
      value: 'file',
      description:
        'write: JSON, {"<field>": value, …}, or "-" for stdin. A field left out stays, null takes it away, "body" is the text below the front matter. A file that is a list takes the whole list',
    },
    {
      name: 'base',
      value: 'sha',
      description: 'write: the sha that read gave; refused if the file changed since',
    },
    { name: 'message', value: 'text', description: 'write: the commit’s message' },
    { name: 'dry-run', description: 'write: print the file and commit nothing' },
  ],
  run: (args, ctx) => import('./content-run').then((m) => m.run(args, ctx)),
}
