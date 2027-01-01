// SPDX-License-Identifier: Apache-2.0
import type { CommandDef } from '../registry'

export const contentCommand: CommandDef = {
  name: 'content',
  summary:
    'The articles of a website you keep on GitHub, as its .pages.yml (the format of Pages CMS) describes them: list the collections or the entries of one, read an entry, or write one as a commit; add makes articles of Word, Markdown and HTML files, as drafts where the website has them, with their pictures and in one commit; init writes a .pages.yml for a website that has none, from the folders of its articles. A written file keeps everything the values do not name, byte for byte. Uses the sign-in of `gladoffice login github`, or a token from the environment, which wins: GITHUB_TOKEN (fine-grained, for <owner/name> alone: Contents, Read and write).',
  usage:
    'content list <owner/name> [--collection <name>] [--search <words>] | read <owner/name> <path> | write <owner/name> [<path>] --values <file|-> [--collection <name>] [--base <sha>] [--message <text>] [--dry-run] | add <owner/name> <files…> [--collection <name>] [--values <file|->] [--publish] [--replace] [--message <text>] [--dry-run] | init <owner/name> [--collection <name>,…] [--message <text>] [--dry-run]   (all: [--branch <name>]; token: GITHUB_TOKEN)',
  options: [
    { name: 'branch', value: 'name', description: 'the branch (default: GitHub’s default branch)' },
    {
      name: 'collection',
      value: 'name',
      description:
        'list: the entries of this collection; write: where a new entry goes that has no path, named as the collection says; add: where the articles go, when several take them; init: what is taken of what was found, with commas (default: every folder of articles, no files of data)',
    },
    { name: 'search', value: 'words', description: 'list: only entries that have every word' },
    {
      name: 'values',
      value: 'file',
      description:
        'write: JSON, {"<field>": value, …}, or "-" for stdin. A field left out stays, null takes it away, "body" is the text below the front matter. A file that is a list takes the whole list. add: fields that all the files get',
    },
    {
      name: 'publish',
      description: 'add: on the website at once; without it the articles are drafts there',
    },
    {
      name: 'replace',
      description:
        'add: writes over the entry that has the name already, which keeps its date, its address and what the file does not say; without it the new one gets a number',
    },
    {
      name: 'base',
      value: 'sha',
      description: 'write: the sha that read gave; refused if the file changed since',
    },
    { name: 'message', value: 'text', description: 'write, add, init: the commit’s message' },
    {
      name: 'dry-run',
      description: 'write, init: print the file and commit nothing; add: say what would be written',
    },
  ],
  run: (args, ctx) => import('./content-run').then((m) => m.run(args, ctx)),
}
