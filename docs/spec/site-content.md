<!-- SPDX-License-Identifier: Apache-2.0 -->

# Website content

Beta. The content manager for published websites (decision 2026-12-31). The design of a website belongs
to GladOffice, its articles to the repository it was published to
([publish-site.md](publish-site.md), 7). Here a person opens that repository, writes, changes and deletes
articles, and each save is one commit; the site's own build puts it on the web. There is no server of
ours: the page talks to `api.github.com` with the user's own token, the one Publish keeps.

What a repository holds is described by its `.pages.yml`, the format of Pages CMS
(<https://pagescms.org/docs/configuration/>), so both programs edit the same site. The app is ours: no
code of Pages CMS is in it.

**State.** All of it is built: the core `packages/site-content` without browser or UI, the page
`apps/web/src/content/`, the desktop app's main process side and `gladoffice content`. Not tried yet with a
real token.

A website that has no `.pages.yml`, such as one GladOffice did not make, gets one from what its folders hold (11).

Not in the first version: blocks, buttons that start workflows, changing branches, trees of folders,
front matter other than `---` and `+++`, whole files of TOML, rich text kept as HTML. Never: invitations
and roles, which need a server.

**Size budget:** the core 1,650 lines without tests (1,500 until the review of 2026-12-31, whose mends took the rest), its
preview, drafts and desktop side 350; the desktop app's main process 200; the screens with preview and drafts 3,100 lines with their
CSS, without the dictionary (decision 2026-12-31, after 1,150 and 2,000 had proved too small); `gladoffice
content` 350. For a website without `.pages.yml` (11): `detect.ts` and `detect-fields.ts` 640 (480
until the media folder and the forms of dates of real websites came in), `toml-edit.ts` 260, its component 170,
the command 70.

## 1. The screens

**Where it is opened.** One entry, in the Publish dialog of a website for GitHub: **Edit articles…**,
shown once the document was published as an Astro project (`site.publish.github.astro`), also right after
publishing. And one address of its own, `#/content?repository=<owner/name>&branch=<name>`, which can be
kept as a bookmark; without a repository it asks for one. No Home card, no menu entry.

It is a page of the shell in Home's place, as Batch convert is, loaded on first use
(`apps/web/src/content/`). It has four views, each with its own address, so the browser's Back returns to the
same entry. Home, in the bar and in the page, leaves it; the opened website stays open for this visit and what
was typed stays as a draft.

**A. Open a website.** Only when no repository is given, or no token is kept.
"Open a website" · "Each save is published with the next build of the website." · fields "Repository" (hint "owner/name"), "GitHub token" with the link "Create a token"
and "Give it only this repository, with the permission Contents, Read and write." · checkbox "Remember
the token in this browser, unencrypted" (not in the desktop app) · button "Open". The token field is the Publish dialog's component.

**B. The list.** Left the content: groups with their collections and single files by label, below them
the media libraries. Right the chosen collection: its name, "Search" field, button "New entry", and a
table. The first column is the title, a link to the entry; then the configuration's columns; a click on a
column's head sorts. An entry without its text yet shows its file's name; "Reading {done} of {total}"
stands above the table meanwhile. Marks beside a title: "Draft on this device", "Draft" (its `draft`
field), and the languages it has. Empty: "No entries yet." and with a search "Nothing found." A menu on
the row: "Open", "Duplicate", "Rename…", "Delete…", "Open on GitHub".

**C. The entry.** The top bar: Back, the title, "Unsaved changes" or "Saved", "Preview" (a switch), "Save".
With languages, tabs with their names; one without a file says "No {language} version yet." with the button
"Create it", which starts from the default language's values. Below, one form:

- each field with its label, description and problem; required ones say "Required";
- string, number and color as inputs, text as a growing text box, boolean as a switch, date as the date
  field of `packages/ui` (a format with a time as text), select as its Select, code as a plain text box in the code font;
- image and file: the picture or the name, "Choose…", "Upload…", "Remove";
- reference: a searchable list of the other collection's titles;
- object: a group with its fields; lists: the items with "Add item", "Move up", "Move down", "Remove";
- rich text: a visual editor (headings, bold, italic, link, lists, quote, code, table, picture) with the
  switch "Markdown", which shows the source. A block it cannot show is a box "Kept as source" with its text;
- a field of a kind the app does not know: its value as text and "This field cannot be changed here."
- hidden fields are not shown.

At the end of a new entry: "File name", when the configuration lets the person choose it. A single file
opens in C at once. A file of text alone is one text box. A file that cannot be read shows its text and
"This file has a mistake: {reason}", and can be mended there.

**The visual editor** is the one `packages/markdown-docx` has already: Tiptap with that package's own
extensions, by which Docs reads and writes its Markdown files and `rich-text.ts` reads and writes here. Today
it runs without a page; the screen gives it an element, a node view for source blocks and a toolbar (`apps/web/src/content/visual.ts`,
`RichText.svelte`). The
Docs editor itself is not used: its document is Word's, with pages and a ribbon, and a Markdown file would go
through Word's model. It loads when an entry with a rich text opens. It adds no library to the build:
measured in a build of 2026-12-31 (Brotli), its chunks are there for Docs, about 85 KB for Tiptap and
ProseMirror, 28 KB for `editor.ts` and 34 KB for the extensions, besides marked and KaTeX. New are our own
node view and toolbar, one chunk that should stay below 5 KB.

**D. Media.** The library's files as a grid with their names, "Search", "Upload…", and for each "Copy
address", "Open on GitHub", "Delete…" ("{count} entries use this file." when their texts name it).

**Preview** shows the entry in the site's own article design (8).

**Questions**, in the app's own dialogs:

- Delete: "Delete “{title}”? It leaves the website with the next build. The repository's history keeps
  it." · "Delete" · "Cancel"
- Leaving is never asked about: the draft stays (9).
- Conflict: "“{title}” was changed on GitHub while you were editing." with both texts side by side, "Yours"
  and "On GitHub", differences marked · "Keep yours" · "Take the one on GitHub" · "Go on editing". Keep
  yours saves over what is there now, after one more comparison; Take keeps the own version as a draft
  that "Undo" brings back. Deleted there: "“{title}” was deleted on GitHub." · "Save it again" ·
  "Discard yours".

**During a save** everything can be used. A save takes the form as it is when Save is pressed; when it ends, only
what the form is compared with moves on (the file's text and git's name of it), never the form. What was
typed or added meanwhile is "Unsaved changes" and goes with the next save. This is the same when the entry
was left: its draft goes, or stays with what is newer, and only an entry that is still open changes the
address. A new entry keeps its form and the focus after its first save. An entry that is opened again while
its save runs waits for it. A new entry whose name another person took meanwhile gets the next free one.

A text the visual editor cannot write as Markdown is never saved as an empty or an older one: the save is refused
with "This text cannot be written as Markdown. Undo the last step, or switch to Markdown, which has the text from
before it."

A token GitHub turns down, or one without the permission to write, brings the token field of A with the reason;
the same entry opens with its draft once another token is given.

**After a save**: "Saved. The website shows it after its next build." with the link "See the commit".

**Failures** use Publish's reasons and texts, and add:

| What                         | What it says                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| no `.pages.yml`              | what was found (11); without anything: "No articles were found." and what is looked for |
| a `.pages.yml` with mistakes | "Some parts of .pages.yml could not be read and are left out:" and the places           |
| no `.pages.yml` that is YAML | ".pages.yml has a mistake: {reason}"                                                    |
| `required`                   | "Fill in this field."                                                                   |
| `type`                       | "This is not a number." / "…date." / "…color, such as #1a2b3c."                         |
| `pattern`                    | the configuration's own message, or "This does not have the right form."                |
| `short`, `long`              | "At least {n} characters." / "At most {n} characters."                                  |
| `low`, `high`                | "At least {n}." / "At most {n}."                                                        |
| `few`, `many`                | "At least {n} items." / "At most {n} items."                                            |
| `choice`                     | "Choose one of the list."                                                               |
| upload `type`, `size`        | "This library does not take {extension} files." / "The file is larger than {size}."     |
| no connection                | "GitHub could not be reached. Your draft is kept on this device."                       |

A save with problems is not sent: the first one gets the focus, and "{n} fields need attention" is said.

**Accessibility.** Everything works with the keyboard: Ctrl+S or ⌘S saves, Escape closes a dialog, list
items move with their buttons (no drag alone). Each input has its label; problems are tied to it with
`aria-describedby`, also one that comes later, and announced once. A number box with something that is no number says so and is
never saved as empty. The list is a table with `aria-sort`. Focus goes to the heading
of a view that opens and returns to the row that was left. Both themes.

**Phone.** Under 700 px the content list is a menu above the table, the table shows title and date, the
form is one column, and Preview takes the place of the form.

## 2. What is read of `.pages.yml`

`readConfig` (`config.ts`). It lies at the root of the repository.

- **content**: `collection`, `file`, `group`, with `name`, `label`, `path`, `fields`, `format`, `filename`,
  `subfolders`, `exclude`, `operations`, `list` (a file that is a list), `view` (`fields`, `primary`, `sort`,
  `search`, `default`), `i18n`.
- **fields**: string, text, rich-text, code, number, boolean, date, select, color, image, file, reference,
  object; `label`, `description`, `required`, `default`, `readonly`, `hidden`, `list` with `min` and `max`,
  `pattern`, `localized`, `options`, and `component`.
- **media**: one or several libraries, `input`, `output`, `extensions`, `categories`, `rename`, `maxsize`.
- **i18n**: languages, with one file each (`files`: by file name or folder) or in one file (`fields`).

Formats: `yaml-frontmatter`, `toml-frontmatter`, `yaml`, `json`, and files without fields as plain text. A field or format of
another kind is `other`: shown, never changed, and saved as it was. So is a file whose whole content is
`localized`.

Not read: `actions`, `settings`, `icon`, `commit`, `large`, `view.layout`. A part with a mistake is left out
and named in `problems`; the rest works. A path that leaves the repository is a mistake.

## 3. Checks

`problemsIn` (`validate.ts`) before each save. A value the file has already is no problem, so an old
mistake never stops the change of another field. Read-only, hidden and unknown fields are not asked for.

A date is kept in the field's own form (`format`) when that is made of year, month, day, hour, minute and
second in digits, and an offset (`XXX`, `xx`) at its end, which a new entry gets from this device. With names of
months, 12 hours or a `timezone` the field is edited as text.

Some patterns take twice as long for each further letter, and a regular expression cannot be stopped. So
ever longer pieces of the text are tried first, from both ends, and when a tenth of a second is over the
text counts as right.

## 4. Nothing else changes

`readEntry` and `writeEntry` (`entry.ts`, `yaml-edit.ts`). What the person did not change stays byte for byte:
the order of keys, comments, quotes, blank lines, line ends, a byte order mark, unknown keys.

- The new values are compared with the file's. Each one that differs is cut into the text at its place; a
  new key goes to the end, one taken away takes its line, items of lists too.
- **A text is a proposal, and it is read again.** Only one that reads as the wanted values is written.
  Else the texts are written in double quotes, then by the YAML library (comments and order stay,
  spacing may not). This is the case for anchors, where each alias becomes its own copy, and for a list
  whose kind of item changed. If that fails too, nothing is written.
- **Numbers** have more digits in a file than a program keeps (the id of a post): a number the file has is
  always written with the file's own signs. Two that this program cannot tell apart are not written anew.
- An item of a list that only moves takes its text along, with the comments inside it.
- A key `body` of the front matter is hidden by the text below it, and stays.
- New text takes the quotes of the old one. What YAML 1.1 would read as a switch or a date (`yes`,
  `2026-12-31`) is quoted, since site builders still do; the value of a date field is not.
- An optional field that is made empty is taken out of the file. One that was empty before stays.
- A file that changes keeps the line ends of its unchanged lines, also when they are mixed.

**The file says how its front matter is written**, not the configuration: many Hugo sites have `---` in one
article and `+++` in the next. The collection's format counts for a new file and for one without front matter.
Front matter this app does not write (`---js` of Eleventy, `{` of Hugo) is a `DataError`, so nothing is put above it.

**TOML front matter** (`toml-edit.ts`) is read by smol-toml. A change is cut into the text as in YAML: a small
scanner finds the place of each key, in tables, with dots and in quotes, and of each item of a list. A new
key goes behind its last neighbour, a new group in braces, a date without quotes unless the old one had
them. A list or a group on one line is written item by item, and an item that did not change keeps its text and its
comments, also at another place. A text with a line that begins with `+++` goes on one line, as it would end the
front matter. The result is read again; there is no second way, so a change inside of `[[tables]]`, or in a
group on one line that has keys with dots, is refused.

**Rich text** (`rich-text.ts`) is Markdown through the shared editor schema of `packages/markdown-docx`, whose
save writes every unchanged block as the file has it
([docs-markdown-ui.md](docs-markdown-ui.md), Source text of blocks). A block with something the schema
does not have becomes a source block with its own text: HTML, footnotes, template tags (`{{ }}`, `{% %}`),
`:::` directives, GitHub alerts, links of wikis (`[[ ]]`), formulas in `$$` inside a line, imports of MDX. Blocks
without a blank line beside such a one are in the same source block. If the parser does not give back the text exactly, the
whole body is one source block.

The article alone holds source blocks: a quote or a list does not take one in, since the writer has no form for it.
A picture alone in its paragraph comes from the parser without the paragraph and gets one for the editor.
`writeRichText` refuses a source inside of another block; it never answers an empty text for one.
A source block that is cut or copied is one again where it is pasted.

Each block of the article has the direction of its own text (`dir="auto"`, not in the file), so the bullets, the quote bar and the
columns of a left-to-right text are at its left in a right-to-left app, and the other way round.

## 5. Files

`files.ts`. A collection's entries are the files below its path with the extension of its `filename`,
without hidden and excluded ones. A new entry is named by the template (default
`{year}-{month}-{day}-{primary}.md`); letters of every script stay, and a name that is taken, in either
case, gets `-2`. A picture goes into the library's `input` and is written with its `output`.

## 6. The list

`list.ts`. Search wants every word, in the title, the file's name and the configuration's search fields,
without regard to case or accents. Titles are sorted as people count (9 before 10); entries without a value
are last in both directions. A text is parsed once, not again after each hundred that come or after a save.

## 7. GitHub

`openContent` (`repository.ts`) over `packages/cloud-storage/src/github-repo.ts`.

**How many requests.** The names of all files come with one request for the whole tree, so a folder needs
none of its own. The titles are in the files, and REST gives one file a request. GraphQL gives many: a
hundred texts by their git names in one. Its endpoint `https://api.github.com/graphql` answers web pages
(checked on 2026-12-31 without a token: the preflight allows `Authorization` and `POST` from every origin)
and needs the token always. A folder of 500 posts costs:

| What                                     | Requests |
| ---------------------------------------- | -------- |
| repository, branch, commit, tree         | 4        |
| `.pages.yml`                             | 1        |
| 500 texts, a hundred at a time (GraphQL) | 5        |
| **the list with its titles**             | **10**   |
| an entry that is opened                  | 0        |
| a save (3 to read again, 3 to commit)    | 6        |
| each new picture of a save               | 1        |

GitHub allows 5,000 REST requests an hour, and 5,000 points of GraphQL counted apart. Texts are kept by
git's name of their content. A list reads the files' names again each time it opens (3 requests more, the first time too), and asks only
for the texts that changed. The list shows itself at once
with file names, and the titles come in parts of a hundred.

- GitHub cuts long texts in GraphQL and mends broken ones. A text counts only when git's hash of it is the
  file's; any other is read alone when it is opened. A file that is no UTF-8 text is said, never taken for
  a missing one.
- **Limits:** 5,000 texts for a list, the others go by file name; 100,000 files in the repository (GitHub's
  own limit of a tree: `too-many`); 100 MB a file.

**A save** is one commit with the entry, its pictures and, for a rename, the old file's removal. The branch
is read again first. Commits of others stay. If one of them touched a file of this save, nothing is sent,
and `ContentConflict` has the text that is there now; the person decides (1). A branch is never forced.

**The token** is Publish's: in the web app memory, or with Remember the browser's storage.

**The desktop app.** The page never has the token (publish-site.md, 3). `contentOf` keeps the texts and
works over a `ContentStore` (`store.ts`): in the web app and the CLI `githubStore`, in the desktop app's page
`desktopStore` (`desktop.ts`), which asks the main process (`apps/desktop/electron/content.ts`), where
`githubStore` runs with the token of the keychain.

- The page may open a repository, and ask for its files, texts and pictures, without a question. A person agrees
  in the native dialog to the first save to a repository, once until the app closes. Cancel is the default.
- A save never touches a hidden file or folder, such as `.github`, whose workflows would run. The one exception
  is a new `.pages.yml` (11); one that is there is never written.
- The session's guard (`publishMayReach`) lets requests out only while a call is served, to Publish's paths at
  GitHub and to `/graphql`. That one address can change everything the token reaches, so only a `POST` whose
  text is a `query` passes; a `mutation` is refused, and so is a body the guard cannot read.
- Forget token, Clear all data and a page that is loaded anew close what is open. A website that is still on the
  screen opens its repository again with its next call, with the token that is kept then; without one the page asks for it. Work fully offline ends the
  requests that run and refuses the next.

## 8. Preview

`openPreview` (`preview.ts`). The entry in the site's own article design, in the content origin's `show` frame
(architecture.md, Outside content), which runs no script but its own. Its page is built from data: the
values as text in the markup of the export's post page, the Markdown as HTML through the sanitiser of the
Email viewer (`@gladoffice/viewer-email/sanitize`), and the repository's `tokens.css`, `site.css` and
`article.css` as text without what they load. Its policy loads nothing. Pictures come from the repository as
`data:` addresses, once each; one that was just added comes from the draft, and one of another site is left
out. The site's fonts are not loaded: a font this device does not have is replaced.

It is offered where `src/styles/article.css` is there, also below a folder, and follows typing after a short
pause.

## 9. Drafts

`draftsOf` (`drafts.ts`). What is typed is kept in the browser (IndexedDB `gladoffice-content-v1`) by
repository, branch and file, or by the collection (and the entry it is a copy of) for a new entry, once nothing was typed for a second and
when the page is hidden. It holds the text it began from, git's name of it and the pictures that were added,
and a save removes it. Export settings leaves drafts out. A draft opens again with "You have a draft from
{time}." · "Discard". One whose file changed since opens as a conflict. Discard shows the file as it is on GitHub
now, not the one the draft began from.

A rename takes along the drafts of the entry, those of a language that has no file yet, and those of new entries that
are a copy of it. The list marks the first two; the draft of a copy opens with "Duplicate".

A new entry's draft belongs to the browser tab that opened it, until that tab closes (a Web Lock): a new entry in another tab gets a
draft of its own. "New entry" takes up a draft that no other tab has before it begins an empty one.
A version left for the one on GitHub is a draft of its own, which no typing, save or later conflict writes
over: the notice "The version on GitHub is here now." has "Undo", and above the form it stays as "You have a
draft from {time}." · "Undo" · "Discard" until one of them is pressed or the entry is deleted. Undo sets what
is typed at that moment aside in its place. "Clear all data" removes drafts.
Drafts are of this device; the `draft` field of an article is the site's own mark for not showing it.

## 10. The command line

`gladoffice content` (`packages/cli/src/commands/content-run.ts`), over the same core, with the token of
`GITHUB_TOKEN` as `publish --github` has it, and `--branch`:

- `list <owner/name>`: the collections and files with their fields; with `--collection <name>` its
  entries, in the order the configuration gives, and with `--search` only those that have the words.
- `read <owner/name> <path>`: the file as it is; `--json` adds its values and `sha`, git's name of it.
- `write <owner/name> [<path>] --values <file|->`: JSON with the fields to change. A field left out
  stays, `null` takes it away, `body` is the text below the front matter; a file that is a list takes the
  whole list. Without a path, `--collection` names the new entry. It is checked as in 3, and a
  field no one knows, a read-only one or one of another kind is refused. `--base <sha>` refuses a file that
  changed since it was read (`stale`), `--message` is the commit's, `--dry-run` prints the file only.

- `init <owner/name>`: the proposal of 11 for a repository without `.pages.yml`, and the commit of it.
  `--collection posts,authors` names what is taken, else what the screen has ticked; `--dry-run` prints the
  file only. One that has a `.pages.yml` is refused.

It has no deletion, rename or upload yet. No MCP tool: that list is at its cap.

## 11. A website without `.pages.yml`

`findContent` and `configText` (`detect.ts`; decision 2026-12-31). The list of files, which is there already, says
where articles may be, and one request for at most 40 texts says what they are. Nothing is written before the
person presses the button; then `.pages.yml` is one commit, and the list opens. A `.pages.yml` that is there
is never overwritten, also when another person made it meanwhile (`ContentConflict`).

**The screen** (`FoundContent.svelte`), in the place of the list: "We found these articles" · for each a check box, its
name in a field, "{n} articles" or "Data file", and "Details" with the folder, the fields with their types, and what stays as it is ·
what was found and cannot be edited, with the reason · the button "Use these". Nothing found: "No articles were
found." and "GladOffice looks for folders with two or more Markdown files that begin with a title or other details." No editor for the
types: the file can be edited, and Pages CMS reads it too. The component gets the proposal as data and gives back
the choice.

**Where is looked.**

- Markdown and MDX below `content/<section>/` (Hugo, Astro, others), `pages/<section>/`, `data/<section>/`,
  `_posts/`, `_drafts/` and any other `_name/` (Jekyll), the folders that `glob({ base })` in Astro's content
  configuration names (read as text, never run), and any other folder with two or more such files or folders
  with an `index.md`. Folders of years and months, and folders of one page each, belong to the one above. In `_posts` HTML files too.
- What is in a folder that was found is sampled and counted as the list shows it (5): with the folders below it,
  whatever their names, and without hidden ones.
- Articles need front matter in at least half of the samples.
- Files of data: YAML and JSON in `data/`, `_data/`, each as one file with its fields; two or more in a folder below as
  a collection.
- Left out: hidden folders, `node_modules`, `vendor`, themes, output, tests, `archetypes`, layouts; README,
  LICENSE, CHANGELOG and their like; `_index.md`, which is a section and no article.
- `.adoc`, `.org`, `.rst`, `.Rmd` in such a folder, and folders most of whose samples cannot be read, are named as not editable.
- At most 12 collections and 10 files of data. Names that sound like a blog come first, then the larger
  ones, files of data last and not ticked. A folder with `.md` and `.mdx` is two collections, since one has one extension.

**What is said of a field**, from up to 8 samples a folder, spread over its files:

| In the samples                         | In `.pages.yml`                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| texts; texts and numbers               | `string`; `text` with line ends, over 100 characters or called description or summary |
| dates of digits                        | `date` with their form (`format`, `time`), the most frequent one                      |
| the address of a picture the media has | `image`                                                                               |
| true and false, numbers                | `boolean`, `number`                                                                   |
| a list of one kind                     | the same with `list: true`                                                            |
| a group, a list of groups              | `object` with its `fields`; lists of groups not in TOML                               |
| the same `layout` or `type` in all     | hidden, with that `default`, so that a new article has it                             |
| the text below                         | `rich-text`; `code` in HTML, and in MDX with imports, components or braces            |
| anything else, or only empty values    | not named: it stays as it is, and the details say so                                  |

`required` only when each of three or more samples has it. `settings.content.merge: true` goes with it: Pages CMS
would otherwise take out the keys that are not named. `{{ }}` and `{% %}` are named in `options.preserve` for its editor.

**Media**: the pictures the samples name are looked for among the files; the pair of folder and address that most
of them have is `input` and `output` (`src/assets` and `../../assets` too). Without any, a folder such as `images` in
`public`, `static` or the root.

**The names of new files** follow most of the old ones: a date before the name, a folder with `index.md`, folders
of years and months, or the name alone.

A tree GitHub cuts short is refused as everywhere (`too-many`).

**Tried on 2026-12-31** with the public archives of 16 websites: see the list in the test `detect.test.ts` for the forms
they brought. Each article was read and written back the same, and with one field changed only its line differed.

## Tests

`packages/site-content/tests/` (GitHub is played by `fake-github.ts`, no network):

`config.test.ts`:

- `a .pages.yml is read with its groups, components, libraries and languages`
- `a field or a format this app does not know is shown and never changed`
- `what is wrong in a .pages.yml is named, and the rest is read`
- `a component that holds itself ends`

`entry.test.ts`:

- `an entry that was not changed is the same bytes`
- `a changed value changes its own text alone`
- `a new value goes to the end, and one taken away takes its line`
- `Windows line ends stay, and a new line has them too`
- `text that other readers take for a date or a switch is quoted, a date is not`
- `a file without front matter gets one, and an empty body its first text`
- `JSON keeps its indents, its order and the text of its numbers`
- `a list of objects keeps keys no field knows`
- `anchors keep their meaning`
- `a number nobody changed keeps its digits, also when its item moves`
- `the ways for difficult values keep the comments and the digits of the others`
- `a key of the front matter that is called body stays`
- `any change of any values reads back as those values, and leaves other lines alone`
- `a field left or made empty is not written, one the file has empty stays`
- `a new entry starts with the defaults and today`
- `a new file has its keys in the order of the configuration`

- `the file says how its front matter is written`
- `front matter this app does not write is refused`

`toml-edit.test.ts`:

- `a value that changes changes its own text alone`
- `a new key goes behind its neighbours, and one taken away takes its line`
- `a list keeps the text of its other items`
- `a date and a text keep their kind`
- `a group on one line and a moved item keep the text of what did not change`
- `a list with several items on a line loses only the one`
- `what has no place is refused`

`detect.test.ts`:

- `an Astro blog, with its pictures beside the source`
- `a Hugo site with TOML and YAML front matter, sections and bundles`
- `a Jekyll site: dated names, drafts, folders of years, data`
- `any folder with two articles, and none of the others`
- `what is counted is what is sampled and listed`
- `a file of data may have a field named body`
- `fields get the type all samples agree on`
- `MDX with components and HTML are edited as text`
- `what cannot be edited is named with the reason`
- `the media folder is found from the addresses in the articles`
- `one request for at most 40 texts`
- `the file is read back without a problem, and has the chosen names`

`rich-text.test.ts`:

- `a text that was not changed is the same bytes`
- `what the editor cannot show is a block of its source`
- `a changed paragraph changes its own lines alone`
- `a source block is edited, moved, added and deleted like any other`
- `a source inside of another block is refused, never written as an empty text`
- `an empty text gets its first paragraph`
- `a source without a blank line beside it takes its neighbours alone`

`validate.test.ts`:

- `each kind of field is checked before a save`
- `a value the file has already does not stop a save`
- `a field that cannot be changed here is not asked for`
- `a field with languages is checked in each`
- `a date is read and written in the field’s own form`
- `a pattern that would take for ever does not`

`files.test.ts`:

- `the entries of a collection are its files, without others`
- `a new entry is named by the template, in every script, and never takes a name that is there`
- `a translation lies where the configuration says, and is read back`
- `a picture’s address and its file are found from each other`
- `a new picture gets a free name, and one the library does not take is refused`
- `a name keeps the letters of its script and fits a file system`

`list.test.ts`:

- `a list has titles, and the file’s name for what cannot be read or is not here yet`
- `a search finds every word, without accents, in titles, names and the searched fields`
- `rows are ordered by title as people count, or by a field with the empty ones last`
- `a text is parsed once, and again when it changed`

`repository.test.ts`:

- `a folder of 500 posts costs ten requests`
- `a text GitHub cut is not taken for the file’s`
- `a save is one commit with the entry and its pictures`
- `a rename is one commit, and a deleted entry is gone`
- `another person’s change of another entry stays, and of the same one stops the save`
- `an entry deleted meanwhile, and a new one whose name was taken, are conflicts too`
- `a slow look at the repository during a save hides no change of another person`
- `a list that is read again during a save does not forget what was saved`
- `a file that is no text is not taken for a missing one`
- `GitHub’s limit in an answer without texts is said`

`drafts.test.ts`:

- `a draft survives closing the tab, and a save removes it`
- `closing the page writes what still waits, and a save forgets it`
- `each branch and repository has its own drafts`
- `a draft that cannot be kept is said`

`preview.test.ts`:

- `the preview shows an entry in the article design of the site`
- `the preview runs no script of the repository`
- `a site without an article design has no preview`

`apps/desktop/electron/content.test.ts`:

- `the desktop app saves through its main process, and the page never gets the token`
- `a person agrees to the first save to a repository, once until the app closes`
- `a conflict reaches the page with the text that is there`
- `a new .pages.yml is saved, and one that is there is never written over`
- `what the page may not ask is refused, and offline nothing leaves`
- `a call that waits to try again sends nothing once the network is switched off` (and once `the token is forgotten`)
- `a website that was open asks for a token after Forget token, and goes on with another one`

`apps/desktop/electron/policy.test.ts`: `GraphQL is reached for queries alone, while a call for content is
served`.

`packages/cli/tests/content.test.ts`:

- `gladoffice content lists, reads and writes entries`
- `a new entry gets its name from the collection, or the path it is given`
- `--dry-run shows the file and commits nothing`
- `what cannot be written is refused, and nothing is committed`
- `a repository without .pages.yml, and no token, are named`
- `init shows what it found, writes it once, and never over a .pages.yml`

`apps/web/tests/components/content-list.test.ts` and `content-entry.test.ts`, the page over the fake GitHub:

- `a changed title is one commit that touches its own line`
- `a rich text is edited as it looks, and what did not change keeps its source`
- `a save with a problem goes to its field and sends nothing`
- `a new article is written with a picture and saved as one commit`
- `a conflict shows both versions, and neither is lost`
- `the own version stays a draft after the one on GitHub was taken, past the notice, a save and another conflict`
- `the preview shows the entry in the design of the site`
- `the media library lists, takes and deletes files`
- `a draft opens again, and Discard brings the file back`
- `a single file opens at once, and one with a mistake is mended as text`
- `each language has its tab, and a new version starts from the default one`
- `a website without .pages.yml shows what was found, and the choice is one commit`
- `a .pages.yml another person made meanwhile is opened, not written over`
- `a website without articles says what is looked for`
- `“Create it” says that GitHub could not be reached`
- `what is typed or added while a save runs stays, and is what the next one saves`
- `a save ends the same when the entry was left, or opened again, meanwhile`
- `a new entry stays open after its first save, and one that was left does not come back`
- `a text the visual editor cannot write is not saved, and Markdown is offered`
- `a block kept as source is not wrapped into a quote or a list`
- `text typed right before a language is chosen stays in its own`
- `a draft goes along when its entry is renamed`
- `a duplicate and a new entry have drafts of their own`
- `a new entry takes the next name when another person has its own`
- `a text file keeps its Windows line ends`
- `a token that may not write is asked for anew, and what was typed is there again`
- `a repository that was renamed on GitHub opens once`
- `a list is read again when it opens`
- `a website whose first content is a single file shows it`
- `Discard of a draft whose file changed shows the file of now`
- `a new entry in another tab has a draft of its own, and is found again once that tab is closed`
- `a new entry that was saved is still open after another token was given`
- `the drafts of a language without a file and of a duplicate go along with a rename`
- `a number box with something else in it is not saved as empty`
- `a problem is tied to its date and to its rich text`

`apps/web/tests/components/content-visual.test.ts`, on articles with every kind of block:

- `an edit of the first paragraph leaves every other block as the file has it`
- `a command over any blocks gives a document that can be written, with its sources`
- `a source block that is cut and pasted stays one`
- `whatever is pasted can be written`
- `each block has the direction of its text, and the file does not say so`

`packages/artboard/src/publish/github.test.ts`, `a failure opens the option it asks for`: the link
"Edit articles…" has the repository and the branch.

`e2e/web/site-content.spec.ts`:

- `an article is written with a picture and saved as one commit`
- `the content manager works with the keyboard and at phone width`
- `a website without .pages.yml opens with what was found`
