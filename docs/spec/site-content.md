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
`apps/web/src/content/`, the desktop app's main process side and `gladoffice content`. The screens of part 1
have the design of 2026-12-31: `Frame`, `Start`, `Articles`, `Article`, `Steps`, `Pictures`, `Versions`.

To check with a real token: a save; whether `GET /user/repos` answers a fine-grained token with its own
repositories only; whether such a token reads the check runs of a public repository.

A website that has no `.pages.yml`, such as one GladOffice did not make, gets one from what its folders hold (11).

Not in the first version: blocks, buttons that start workflows, changing branches, trees of folders,
front matter other than `---` and `+++`, whole files of TOML, rich text kept as HTML. Never: invitations
and roles, which need a server.

**Size budget:** the core 1,650 lines without tests (1,500 until the review of 2026-12-31, whose mends took the rest), its
preview, drafts and desktop side 350; the desktop app's main process 200; the screens with preview and drafts 3,900 lines with their
CSS, without the dictionary (2,940 before the new design, which may take a third more); `gladoffice
content` 350. For a website without `.pages.yml` (11): `detect.ts` and `detect-fields.ts` 640 (480
until the media folder and the forms of dates of real websites came in), `toml-edit.ts` 260, its component 170,
the command 70. Files as articles (12): `import.ts` and `word.ts` 610 (500 until the review of 2027-01-02: the language and replacing at every depth), the screen with its CSS 720, the command 200.

## 1. The screens

**Where it is opened.** In the Publish dialog of a website for GitHub: **Edit articles…**, shown once the document was published as an Astro or a Hugo project (`site.publish.github.astro`, `hugo`), also right after
publishing. And one address of its own, `#/content?repository=<owner/name>&branch=<name>`, which can be
kept as a bookmark; without a repository it asks for one, and without a branch it is the repository's default one, whichever was open.

Two more ways in (decision 2027-01-01):

- **Home's page card "Website content"**, directly after Website & App, only while `knownSites()`
  (`@gladoffice/platform/known-sites`) is not empty: a website was opened here, or published as an Astro or
  Hugo project, on this device. With one such website it opens that website's list, with more
  "Your websites" ([shell.md](shell.md), Website content card).
- **Connect a website…** in the website editor, for a website that was not made here: in its File menu,
  its top bar and on an empty page ([editors/website-app.md](editors/website-app.md)), each to the address
  without a repository.

It is a page of the shell in Home's place, as Batch convert is, loaded on first use
(`apps/web/src/content/`). It has four views, each with its own address, so the browser's Back returns to the
same entry. Home, in the bar and in the page, leaves it; the opened website stays open for this visit and what
was typed stays as a draft.

**For whom.** Somebody who runs a bakery's website and has never seen a repository, and a developer, at the
same screen. The first finds nothing to learn; the second finds the file, its source and the commit one step
away, under "Address and file". The words "repository", "commit", "entry", "front matter" and file names stand there
only. A collection called `posts`, `blog`, `articles` or `news` holds articles; the texts for any other name
nothing ("Add", "Nothing here yet"). Text is 14 px, controls are 36 px high and one accent marks the one next
step of a view.

**A. Your websites.** Without a repository in the address. First the websites that were opened or published on
this device: name, address or `owner/name`, when it was opened; a click opens one. "Add a website" unfolds
two choices, each with a sentence, and what belongs to the chosen one; on a new device they are there at once
under "Edit your website". An address with a repository shows no choice, only the steps.

- **"I have a website"** (chosen at first): the three numbered steps below. With `.pages.yml` the website opens,
  without one its articles are looked for and proposed (11). The sentence says which websites it works with.
- **"New website"** (decision 2027-01-01): Astro (chosen at first, marked as recommended) or Hugo, then "Choose a
  template", the template gallery with every website template and no app design
  (`#/templates?category=website&project=astro`), or "Start blank" (`#/new/site?project=astro`). Either
  opens in the website editor as always, with Article & text pages and List pages on and the project chosen in
  `site.publish.github`, whose `repository` is empty until the first Publish; so Publish as proposes it
  ([publish-site.md](publish-site.md), 7). Once it is published, "Edit articles…" and the Home card are there. No
  second way to publish, and the person makes the repository at GitHub. Test: `a website is connected with the
steps, or made from a template or blank with its project` (`apps/web/tests/components/content-new-site.test.ts`).

The steps of "I have a website":

1. "Get a token from GitHub": what a token is, in one sentence, and "Open GitHub", which opens GitHub's page
   with the name, the validity and Contents, Read and write, filled in (`name`, `expires_in`, `contents`,
   and `target_name` where the owner is known: the parameters GitHub documents for it). The choice of the
   repository has no parameter, so it is said, with GitHub's own English words for what to press.
2. "Paste it here": the field, and "Remember it in this browser" with its warning (not in the desktop app). A
   pasted token is tried at once, a typed one with "Continue". One that GitHub takes is kept, as the choice
   above says.
3. "Choose your website": what `GET /user/repos` answers and the person may write to, last changed first. "It is
   not in the list" takes `owner/name` or an address. A repository without `.pages.yml` is answered here, below
   its row, where the search for articles in repositories of others has its place (one component).

A kept token skips to 3. An address with a repository and no token shows 1 and 2 and then opens it.

In the desktop app there are two steps. The first, "Connect to GitHub", is one button, "Sign in with GitHub"
([publish-sign-in.md](publish-sign-in.md)), and what 1 and 2 have stands behind "Use an access token instead". Somebody who signed in chooses among the repositories
GladOffice may use, in place of the list of 3.

**B. The list.** At the side the website: its name, its address, its collections and single files by label, its
media, "All websites", "Back to Home". Beside it the collection: its label, "New article", "Add from files…" (12),
search, "Show" (all, published, drafts, changes not published), the order, and rows or a table (kept on this device).

- A row has the cover, the title, the date, the languages, the state and a menu ("Open", "Duplicate",
  "Rename…", "Delete…", "Open on GitHub"). The whole row opens the article. A cover is read when its row comes
  into view, one request each and four at a time; it is kept while the website is open, and a row that was
  scrolled away before its turn asks nothing.
- The table has the configuration's columns and the state; a click on a column's head sorts.
- What is only on this device comes first: new articles, and drafts whose file was deleted on GitHub. A click goes on
  with one.
- What is not read yet is a grey shape of a row, never a file name. A file that could not be read has its name and
  the state "Could not be read", never "Published".
- Empty: "Write your first article" with one sentence; with a search or a filter "Nothing found." and "Show all".
- Back from an article finds the search, what is shown and the order as they were; after another list, a single file or the pictures it begins anew.

**C. The article.** The writing stands in the middle, as on a page: a large title, the cover with "Change" and
"Remove" and its description, then the text, 680 px wide, 18 px. The toolbar of the text stays in view; it has
Undo and Redo, for a phone has no Ctrl+Z.
Everything else is at the side in Settings: "View on the website", the date and the short fields first, then
folded groups. A group is called by what is in it: the fields of the type text by their labels ("Summary and
Search result"), the others (color, groups, lists of groups, numbers) by theirs, with more than three the first
two and "…"; the last is "Address and file" ("File" where the address is not known): the address, the file with
its path, the last change with its commit, "Open on GitHub", "Earlier versions", "Edit as Markdown", keyboard
shortcuts. A group with a problem or an empty required field is open.

What a field is follows from the configuration (`placesOf`), never from the values:

| Place       | Field                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------- |
| title       | the collection's `primary` field, when it is a string and no list                              |
| text        | `body` when it is a rich text, else the first rich text                                        |
| cover       | the first image, one called `image`, `cover`, `hero`, `thumbnail` or `banner` before others    |
| description | the string called as the cover with `Alt`, or `alt`                                            |
| date        | the first date, one called `date`, `published` or `pubDate` before others                      |
| state       | the boolean `draft`; it has no switch of its own, the buttons set it                           |
| tags        | a list of strings: words in one field, each with its "Remove"; still moved with the arrow keys |

Without a title or a text (data files, single files) the plain form below is the whole view, one column of
680 px with the same bar. A file that is a list has always the form, whatever its fields are called. A field in two languages stands in its place with the language that is chosen.

**Draft and published.** One model for the `draft` field and the draft of this device:

| State                   | When                                        | Buttons                     |
| ----------------------- | ------------------------------------------- | --------------------------- |
| "Only on this device"   | a new article that was never saved          | "Save draft", **"Publish"** |
| "Draft"                 | the file says `draft: true`                 | "Save draft", **"Publish"** |
| "Published"             | the file is there and says no draft         | "Update", which waits       |
| "Changes not published" | a published one with a draft on this device | **"Update"**                |

"Publish" and "Update" save with `draft: false`, "Save draft" with `draft: true`; "Take off the website" in the
menu does so for a published one. A boolean nobody set is false: a file without `draft` stays without it, unless
the field is required. Each is one commit, as before. What is typed is always kept on this device
without a button. The state is read from the file as it was saved, never from the value in the form, so a
publishing that failed leaves the article what it was. Without a `draft` field there is "Publish" and "Update"
alone. Ctrl+S or ⌘S is "Save draft" for a draft and a new article, else "Update". "Update" is off while nothing
has changed since the last publishing. The menu has "Discard changes" too ("Discard draft" for a new article),
and, where the repository is public, one sentence: "Your files on GitHub are public: anybody can read a saved
draft there."

With languages, tabs with their names stand above the title; one without a file says "No {language} version yet." with the button
"Create it", which starts from the default language's values. The fields, in Settings and in the plain form:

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

A list of words is one field: Enter or a comma ends a word, Backspace takes the last one back, the arrow keys on
a word's "Remove" move it. A word that still stands in the field when the entry is saved counts. What was pasted with
commas between is several words, also with the commas of Chinese, Japanese and Arabic.

**A link's address** is taken as it was meant: `bakery.example` goes to `https://bakery.example`, a mail address to
`mailto:`, and a place on the own website (`/about`, `#prices`, `prices.html`) stays as it is. Where no words are
marked, the address is the link's text.

A picture that is dropped or pasted into the text goes into the library with the next save, as "Upload" does.

There a new entry has "File name", when the configuration lets the person choose it. A single file
opens in C at once. In a Hugo project (`projectAt`, by the settings file whose
folder holds the collection) a Markdown article that would be `index.md`, by its title or typed, is `index_.md`, and
`2.md` is `post-2.md` (`articleFile`, editors/website-app.md, Hugo project); `content write` refuses such a path and
names the free one. Data and other websites keep the name. A file of text alone is one text box. A file that cannot be read shows its text and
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

**D. Media.** The library's pictures as a grid, their names small below them, "Search" and "Upload"; files may
be dropped anywhere on it. A click shows one large at the side, with its size, the articles that use it and a
menu: "Copy address", "Open on GitHub", "Delete…" ("{count} entries use this file."). Where a picture is
chosen for an article, the click chooses it.

**Preview** shows the entry in the site's own article design (8).

**Questions**, in the app's own dialogs:

- Delete: "Delete “{title}”? It leaves the website with the next build. The repository's history keeps
  it." · "Delete" · "Cancel"
- Leaving is never asked about: the draft stays (9).
- Conflict: "Somebody else changed “{title}”" with both versions side by side as they look, "Your version"
  and "The other version": what differs by its label, in every language and also what the configuration does not
  name, then the text in the language that is chosen, changed blocks marked and
  in a changed paragraph the words. The texts are drawn by the visual editor, read only, so nothing of the
  repository runs. "Show source" has both files with their lines marked · "Use my version" · "Use the other
  version" · "Decide later". Use mine saves over what is there now, after one more comparison; Use the
  other keeps the own version as a draft that "Undo" brings back. Deleted there: "Somebody else deleted
  “{title}”" · "Save it again" · "Discard yours".

**During a save** everything can be used. A save takes the form as it is when Save is pressed; when it ends, only
what the form is compared with moves on (the file's text and git's name of it), never the form. What was
typed or added meanwhile is "Changes not published" and goes with the next save. This is the same when the entry
was left: its draft goes, or stays with what is newer, and only an entry that is still open changes the
address. A new entry keeps its form and the focus after its first save. An entry that is opened again while
its save runs waits for it; a new one is then the saved one. A new entry whose name another person took meanwhile gets the next free one,
with what was in the form when Save was pressed. A picture that was added goes with a save when its whole address stands in the text.

A text the visual editor cannot write as Markdown is never saved as an empty or an older one: the save is refused
with "This text cannot be written as Markdown. Undo the last step, or switch to Markdown, which has the text from
before it."

A token GitHub turns down, or one without the permission to write, brings the token field of A with the reason;
the same entry opens with its draft once another token is given.

**After publishing** a small panel under the button: "Saved", "The website is being built", "On the website",
then "View on the website". It asks GitHub for the commit's check runs, where the builds of Cloudflare and of
GitHub Actions both report, every ten seconds while the page is visible, for ten minutes. A fine-grained token
has no permission for check runs, so a private repository is asked for the workflow runs of the commit
instead, which needs Actions, read. Where GitHub refuses both, the panel says "Saved. It is on the website in a
few minutes." and asks no more in this visit: no further right is ever asked for. Only a build that
succeeded is on the website; checks that were skipped beside it do not count. One that failed or was stopped, or
where every one was skipped: "It did not go online. The website stays as it was before." with the link to the run. After "Save draft" the state
beside Back says "Draft saved", without a panel. The panel lies over the settings, so it closes by itself six
seconds after its last word, unless the pointer or the focus is in it; a failed build stays. The state beside
Back then keeps "View on the website". No build within a minute counts as not known. An entry that was left
while it was saved is said in a notice, with the commit.

**The address of the website** is `site` in `astro.config.mjs` or `baseURL` in the Hugo project's `hugo.toml`, else
the repository's `homepage`. That of an article is known for GladOffice's own projects alone: the Astro project
(`/blog/<slug>/`, where the repository has `src/pages/blog/[...slug]/index.astro`) and the Hugo project (where it has
`layouts/blog/page.html`: the `url` of the article's front matter, else its path below `content/` in small letters with
hyphens for spaces). Elsewhere the link goes to the website's first page. With several projects in one repository, the
name and the address are those of the project that holds the articles (`projectAt`), else of the first one found. An
entry of another project has no link: the address of that website is not read.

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

A delete or a rename of an entry another person changed meanwhile is not done, nor that of a picture, also when the change came in while the question stood: "Somebody else changed “{title}”". What
a person can mend or wait for offers no "Report on GitHub". The notice of a save without a connection stands once, and
goes with the next save that arrives.

A save with problems is not sent: the first one gets the focus, and "{n} fields need attention" is said.

**Accessibility.** Everything works with the keyboard: Ctrl+S or ⌘S saves, Escape closes a dialog, list
items move with their buttons (no drag alone). Each input has its label; problems are tied to it with
`aria-describedby`, also one that comes later, and announced once. A number box with something that is no number says so and is
never saved as empty. The list is a table with `aria-sort`. Focus goes to the heading
of a view that opens and returns to the row that was left. It is never lost: after a save it is where it was, or on the
heading when the button went off; after a delete on the next row, after a rename on the row; after a token on the first
website, or on the token's field when GitHub did not take it. Both themes.

**Narrow windows.** Under 1,000 px Settings is a sheet from below, opened by a button in the bar; Escape closes an open calendar or list in it first. Under 760 px
the content is a menu above the list, there are rows only, "Save draft" and Preview are in the bar's menu, and
every target is 44 px high, as on any touch screen. Preview takes the place of the writing. A table or a line of code
that is wider than the text moves in its own frame, never the page.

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
`localized`, and a `localized` `body` below front matter in one file for all languages, which has room for one.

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
  always written with the file's own signs. Two that this program cannot tell apart are not written anew,
  and a list with them takes a change of one item or new ones at its end, nothing else.
- An item of a list that only moves takes its text along, with the comments inside it and the one behind it on its
  line. A new item in the place of one that moved has none of them. A comment on a line of its own stays at its place.
- A comment between a key and its value stays, whatever the new value is; one behind the sign of a block text
  (`| # note`) goes.
- A key `body` of the front matter is hidden by the text below it, and stays.
- New text takes the quotes of the old one. What YAML 1.1 would read as a switch or a date (`yes`,
  `2026-12-31`) is quoted, since site builders still do; the value of a date field is not.
- An optional field that is made empty is taken out of the file. One that was empty before stays.
- A file that changes keeps the line ends of its unchanged lines, also when they are mixed or a lone CR.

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
`:::` directives, GitHub alerts, links of wikis (`[[ ]]`), formulas in `$$` inside a line, imports of MDX, and
any `{` outside of code (`{qty > 0}`, a heading's `{#my-id}`, `{: .lead}`, also `\{`), as the writer would escape signs in an expression. Blocks
without a blank line beside such a one are in the same source block. If the parser does not give back the text exactly, the
whole body is one source block.

The article alone holds source blocks: a quote or a list does not take one in, since the writer has no form for it.
A picture alone in its paragraph comes from the parser without the paragraph and gets one for the editor.
`writeRichText` refuses a source inside of another block; it never answers an empty text for one.
A source block that is cut or copied is one again where it is pasted, and one that is dragged where it is dropped. The browser
tells a new selection late, so the editor reads it first: with an old, empty one the browser would copy the block's label instead.

Each block of the article has the direction of its own text (`dir="auto"`, not in the file), so the bullets, the quote bar and the
columns of a left-to-right text are at its left in a right-to-left app, and the other way round.

## 5. Files

`files.ts`. A collection's entries are the files below its path with the extension of its `filename`,
without hidden and excluded ones. A new entry is named by the template (default
`{year}-{month}-{day}-{primary}.md`); letters of every script stay, and a name that is taken, in either
case and in any language, gets `-2` before the language's mark (`hello-2.en.md`). So does a name whose last or first word the configuration would take for a
language: "Make It" beside an Italian suffix `-it` is `make-it-2.md`. A picture whose path somebody took before the save
gets another one there, in the files and in the values together (`freed`). An entry that is renamed may take its own name in another letter case. A picture goes into the library's `input` and is written with its `output`.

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
| a save (4 to read again, 3 to commit)    | 7        |
| each new picture of a save               | 1        |
| the repositories a token opens           | 1        |
| a look at the build of a save            | 1 or 2   |

GitHub allows 5,000 REST requests an hour, and 5,000 points of GraphQL counted apart. Texts are kept by
git's name of their content. A list reads the files' names again each time it opens (4 requests more, the first time too), and asks only
for the texts that changed. The titles come in parts of a hundred; until then a row is a grey shape.

- GitHub cuts long texts in GraphQL and mends broken ones. A text counts only when git's hash of it is the
  file's; any other is read alone when it is opened. A file that is no UTF-8 text is said, never taken for
  a missing one.
- **Limits:** 5,000 texts for a list, the others go by file name; 100,000 files in the repository (GitHub's
  own limit of a tree: `too-many`); 100 MB a file.

**A save** is one commit with the entry, its pictures and, for a rename, the old file's removal. The branch
is read again first. Commits of others stay. If one of them touched a file of this save, nothing is sent,
and `ContentConflict` has the text that is there now; the person decides (1). A branch is never forced.
A save whose answer was lost may be sent again: a file that is there as it should be is no conflict, and one
that should go and is gone is none only when everything else of the save is there too. Else another person
took it away or renamed it.

An opened repository is that of GitHub's number. The number is asked for again with each later look at the branch, so before each save
(one request); when another repository has the name by now, nothing is read or saved (`repository`), and what was typed stays. In the
desktop app the agreement to save goes by the number too.

**The token** is Publish's: in the web app memory, or with Remember the browser's storage.

**The desktop app.** The page never has the token (publish-site.md, 3). `contentOf` keeps the texts and
works over a `ContentStore` (`store.ts`): in the web app and the CLI `githubStore`, in the desktop app's page
`desktopStore` (`desktop.ts`), which asks the main process (`apps/desktop/electron/content.ts`), where
`githubStore` runs with the token of the keychain.

- The page may open a repository, and ask for its files, texts, pictures and the builds of a commit
  (`content_build`), and for the names of the repositories (`content_repositories`), without a question; the guard
  lets those addresses through for reading only. A person agrees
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
`data:` addresses, once each until the file is another one; one that was just added comes from the draft, and one of another site is left
out. The site's fonts are not loaded: a font this device does not have is replaced.

It is offered where the project of the collection (`projectAt`) has `src/styles/article.css` (Astro) or
`static/css/article.css` (Hugo), also below a folder and beside other projects, and follows typing after a short pause.

## 9. Drafts

`draftsOf` (`drafts.ts`). What is typed is kept in the browser (IndexedDB `gladoffice-content-v1`) by
repository, branch and file, or by the collection (and the entry it is a copy of) for a new entry, once nothing was typed for a second,
every five seconds while typing goes on, and when the page is hidden. WebKit (Safari) drops what a page writes as it
is reloaded, so there a reload loses what was typed since the last of these. It holds the text it began from, git's name of it, the pictures that were added and the file name that was typed for a new entry,
and a save removes it. It is written only when one of these differs from what this page kept last: a tab that only
looked at a draft leaves what another one wrote. Export settings leaves drafts out. A draft opens again as it was left, with the state
"Changes not published" and "Discard changes" in the menu. One whose file changed since opens as a conflict. Discard shows the file as it is on GitHub
now, not the one the draft began from.

The repository goes by GitHub's number of it (`id`), which stays when it is renamed or moves to another account; by
its name only where GitHub gives none.

Two tabs may have the same entry open, and the draft is that of the tab that wrote last. A save, Discard and a rename
remove only what their own tab wrote or opened last (`removeOwn`): a newer draft of another tab stays, and
opens as a conflict.

A rename takes along the drafts of the entry, those of a language that has no file yet, and those of new entries that
are a copy of it. The list marks the first two, and has every other draft of the collection as a row of its own: those of new entries,
which their address names (`draft`), and those whose file is gone.

A new entry's draft belongs to the browser tab that opened it, until that tab closes (a Web Lock): a new entry in another tab gets a
draft of its own. "New article" begins an empty one; an address without `draft` takes up one that no other tab has.
A version left for the one on GitHub is a draft of its own, which no typing, save or later conflict writes
over: the notice "The version on GitHub is here now." has "Undo", and above the form it stays as "You have a
draft from {time}." · "Undo" · "Discard" until one of them is pressed or the entry is deleted. Undo sets what
is typed at that moment aside in its place. "Clear all data" removes drafts.
Drafts are of this device; the `draft` field of an article is the site's own mark for not showing it.

## 10. The command line

`gladoffice content` (`packages/cli/src/commands/content-run.ts`), over the same core, with the token of
`GITHUB_TOKEN` or the sign-in as `publish --github` has it, and `--branch`:

- `list <owner/name>`: the collections and files with their fields; with `--collection <name>` its
  entries, in the order the configuration gives, and with `--search` only those that have the words. `--search` without a collection is refused.
- `read <owner/name> <path>`: the file as it is; `--json` adds its values and `sha`, git's name of it.
- `write <owner/name> [<path>] --values <file|->`: JSON with the fields to change. A field left out
  stays, `null` takes it away, `body` is the text below the front matter; a file that is a list takes the
  whole list. Without a path, `--collection` names the new entry. It is checked as in 3, and a
  field no one knows, a read-only one or one of another kind is refused. `--base <sha>` refuses a file that
  changed since it was read (`stale`), `--message` is the commit's, `--dry-run` prints the file only.
  All of this holds at every depth (`withGiven`, `given.ts`): a field of a group and a language of a field are
  changed alone, and a read-only value inside a group stays or is refused. A list is given as a whole: its items
  have their read-only values as `read --json` shows them, in any order, and an item that leaves them out while
  they are in no other item is refused. A value that is as in the file is never refused.

- `init <owner/name>`: the proposal of 11 for a repository without `.pages.yml`, and the commit of it.
  `--collection posts,authors` names what is taken, else what the screen has ticked; `--dry-run` prints the
  file only. One that has a `.pages.yml` is refused.

- `add <owner/name> <files…>`: files as new articles (12).

It has no deletion or rename yet. No MCP tool: that list is at its cap.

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
of them have is `input` and `output` (`src/assets` and `../../assets` too). Where the repository has several Astro or
Hugo projects, an article's pictures are looked for in its own (`projectAt`) alone; of two that fit as well, the one nearer to the article counts. Without any such picture, a folder such as `images` in
`public`, `static` or the root.

**The names of new files** follow most of the old ones: a date before the name, a folder with `index.md`, folders
of years and months, or the name alone.

A tree GitHub cuts short is refused as everywhere (`too-many`).

**Tried on 2026-12-31** with the public archives of 16 websites: see the list in the test `detect.test.ts` for the forms
they brought. Each article was read and written back the same, and with one field changed only its line differed.

## 12. Files and documents as articles

Files of the user's own become articles, several at once, and so does a document that is open in Docs (decision
2027-01-01). The core is `import.ts` (`articleFrom`, a file's text and what is known of it as the values of an entry) and
`word.ts` (`wordFacts`, what a Word file says of itself and what Markdown has no form for). The
app and the command line only make the Markdown, each with the converter it has: Docs' Save As (conversions.md) in
the app, `convert --to md` in the command line. No AI.

**Which files.** `.docx .docm .dotx .dotm .gladdoc .doc .odt .rtf .html .htm .md .markdown`; the command line takes those
it converts itself, without `.doc`, `.odt` and `.rtf`. In the app each but Markdown goes by way of Word, so
there is one way for all. Pictures a Markdown file names by a path are taken from the files that were added with it
(by their names), in the command line from beside the file.

**Which collections.** One that takes new entries and has a rich text (`placesOf`); others do not show the button.

**What becomes what.** A field is filled only where the collection has it and a person may change it.

| Of the article | From                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| title          | front matter, the title in the document's properties, its paragraph in the style Title, a heading it begins with, the file's name |
| date           | front matter, the day the document was created; today for a document handed over from Docs                                        |
| description    | front matter, the description in the properties                                                                                   |
| author         | front matter, the authors in the properties                                                                                       |
| language       | front matter, else the language of the text, where the collection has languages or such a field                                   |
| slug           | the title, as a part of an address                                                                                                |
| draft          | true, where the collection has a draft mark                                                                                       |
| others         | front matter of the same name whose value fits the field                                                                          |

- A heading or a Title paragraph at the start that says the title leaves the text, as the website shows the title
  above it. A heading after other text is a part of the text and no title.
- The other headings move together, so that the highest is of level 2. Without a title field they stay.
- A picture goes into the library of the text, called after the title with a number, without its camera
  data, once however often it is shown, with its alternative text. One of a kind the library or a browser does
  not take is written as WebP, PNG or JPEG, whichever the library takes first; where that is not possible its
  alternative text stands in its place and it is named.
- What else such a heading holds (a picture, a link, a footnote) stays at the start of the text. The title of a Word file is
  what a reader sees once its tracked changes are accepted. Front matter called as the field of the text is a detail.
- Pictures go into the commit when the final text and fields show them (`articleText`), and no others.
- A date with an offset stays the same moment where the field has a time; a day alone stays the day that was written.
- In a collection of `.mdx` files `{` and `<` outside of code are escaped, which would break the website's build; only
  plain tags that a text from Word has (`<u>`, `<sub>`, `<br/>`…) stay, and pictures in HTML become Markdown.
- Nothing is invented: a required field that is empty is asked for.

**What is left out is named**, for each file, before anything is saved: comments, page headers and footers, hidden
text, text colors, columns, text boxes (their text stays), tracked changes (the text is as if they were
accepted), formulas (they stay as LaTeX), pictures that could not be taken, and front matter the collection has no field for.

**The name of the file** is that of a new entry (5). Where it is taken, both are kept unless the person chooses to
replace the one that is there. Replacing keeps every field the new file says nothing of, and the date, the slug and
the draft mark: an article that is on the website stays there, at its address and its place in the order. What the file
does not say itself (a default, today's date, a title made from the file's name) replaces nothing, at every depth of its
groups. The leave to replace is for one path and the file as it was there: it ends when the article goes to another path (another
title, language or order, also when it comes back) or somebody changes the file, and no save is tried a second time by itself.

**Shown is saved.** The list and the commit take every path from one place (`Adding.places`): each article beside those
before it, also those that stay because they lack something; the day in a name is that of the reading. The
commit takes values, pictures and paths in one step. What is typed while GitHub answers stays as a draft of the article that
was saved ("Changes not published"), and an article that is opened meanwhile waits for the answer. The language has one
place: the article's own language field if it has one the website knows, which the choice in the row changes too.

**The screen** (`AddFiles.svelte`, address `add=1`; loaded when it is opened, and the converter with the first file).
"Add from files…" stands beside "New article", and files may be dropped on the list. Each file is a row: its title and date as
fields, its language where there are several, the file's name and its folder, what is left out, every required
field that is empty, and "Keep both" or "Replace it" where the name is taken. "Open" shows it as any other article;
Back returns to the list. Each is a draft of this device (9) from the moment it was read, so
nothing is lost when the tab closes.

- Files are read one after the other, and the row says so. One that cannot be read says why, and the others go on.
- "Save {n} drafts" and "Publish {n} articles" save all that are complete as one commit, with their pictures; where the
  collection has no draft mark there is only the second. One that lacks a field stays in the list.
- Afterwards the list of articles is shown, with a notice. A save that failed leaves everything as it was.

**From Docs.** File › "Publish as article…" (`data-command="file.publish-article"`, the shell's row as Inspect document…,
office-hidden-data.md, Editors) hands the document as it is now, saved or not, to the start of the
content manager, which says which document it is: the person chooses the website, then the collection where several
take articles, and is at the same screen. The row is always there; without a website the start has the steps to connect one. The
document itself is not changed.

**The command line.** `gladoffice content add <owner/name> <files…>`, with `--collection` where more than one takes articles.
`--values` gives fields for all files, `--publish` saves no drafts, `--replace` writes over an entry of the same name,
`--dry-run` says what would be written. A file that cannot be read or lacks a required field is named in `skipped`, and
the others are saved in one commit; the exit code is an error when none was. No MCP tool: that list is at its cap.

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
- `a list with two numbers that look the same here is not put in another order`
- `the comment behind an item moves with it, and a new item has none`
- `a comment between a key and its value stays when the value changes`
- `a sign for the start of the line stays in the lines that did not change`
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
- `the media folder is that of the articles’ own project among several`
- `one request for at most 40 texts`
- `the file is read back without a problem, and has the chosen names`

`rich-text.test.ts`:

- `a text that was not changed is the same bytes`
- `what the editor cannot show is a block of its source`
- `a changed paragraph changes its own lines alone`
- `a source block is edited, moved, added and deleted like any other`
- `a block with a brace outside of code is a source`
- `a text that is one source ends as it did`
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
- `no new article of a Hugo project is called index or a number alone`
- `a path that would hide other articles of a Hugo project gets another name`
- `a name that is taken in any language gets its number before the language`
- `a name whose last or first word would be taken for a language gets a number`
- `a picture whose name was taken meanwhile gets another, and so do its addresses`
- `a translation lies where the configuration says, and is read back`
- `languages in folders beside the entry are found in a collection at the root too`
- `a picture’s address and its file are found from each other`
- `a file is used where its whole address stands`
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
- `a rename of an entry another person renamed meanwhile is a conflict, and one sent twice is none`
- `a repository that took the name of the opened one gets nothing`
- `a slow look at the repository during a save hides no change of another person`
- `a list that is read again during a save does not forget what was saved`
- `a file that is no text is not taken for a missing one`
- `GitHub’s limit in an answer without texts is said`

`drafts.test.ts`:

- `a draft survives closing the tab, and a save removes it`
- `closing the page writes what still waits, and a save forgets it`
- `a save leaves the newer draft of another tab, and removes what its own tab wrote`
- `each branch and repository has its own drafts`
- `a draft that cannot be kept is said`

`places.test.ts`:

- `the title, the text, the cover, its description, the date and the draft mark are found`
- `the website’s name and address come from its project, else from the repository`
- `an article of a Hugo project has its own address`

`preview.test.ts`:

- `the preview shows an entry in the article design of the site`
- `the preview shows an article of a Hugo project in its design`
- `the preview runs no script of the repository`
- `a site without an article design has no preview`

`apps/desktop/electron/content.test.ts`:

- `the desktop app saves through its main process, and the page never gets the token`
- `a person agrees to the first save to a repository, once until the app closes`
- `a repository that took the name of an agreed one is asked about, and gets nothing of the open one`
- `a conflict reaches the page with the text that is there`
- `a new .pages.yml is saved, and one that is there is never written over`
- `what the page may not ask is refused, and offline nothing leaves`
- `a call that waits to try again sends nothing once the network is switched off` (and once `the token is forgotten`)
- `a website that was open asks for a token after Forget token, and goes on with another one`
- `the page learns what a token opens and how far a build is`

`apps/desktop/electron/policy.test.ts`: `GraphQL is reached for queries alone, while a call for content is
served`.

`import.test.ts`:

- `what stands beside the title in its heading stays`
- `front matter called as the field of the text does not take its place`
- `in MDX nothing outside of code begins a component or an expression`
- `a date with an offset stays the same moment`
- `an entry that is replaced gets only what the file itself names`
- `only pictures that the final text shows go with it`
- `the number of a name that is taken stands before the language`
- `the title of a Word file is the text that is seen and accepted`
- `the title is the property, the Title paragraph, the heading at the start or the file’s name`
- `date, description, authors, slug, language and the draft mark go where the collection has them`
- `front matter fills fields of its name, and what fits none is named`
- `pictures go into the library once, with a safe name and their alternative text`
- `a picture the library does not take is written in a format it takes, or named`
- `a Markdown file’s pictures are taken from beside it`
- `a text for MDX has no sign that would be code`
- `tables, lists, footnotes, links and code stay as they are`
- `an entry that is replaced keeps what the file says nothing of, and its draft mark`
- `what is saved is a draft or not, and an entry that is replaced stays what it is`
- `a name that is taken gets a number, and the entry that has it is said`
- `the last word of a title is no language, and replaces no other article`
- `the file is named for the language its own field says, and the field follows the choice`
- `a collection takes files when new entries and a rich text are possible`
- `a Word file says its title, authors and day, and what Markdown has no form for`

`packages/cli/tests/content-add.test.ts`:

- `content add makes drafts of Word and Markdown files with their pictures, in one commit`
- `--replace keeps the date and the state of the entry, --publish saves no draft`
- `--values changes one field of a group in an entry that is replaced, and not what is read-only`
- `--replace takes no word of a title for a language, and keeps what is inside a group`
- `a picture that --values takes out of the text is not committed`
- `a dry run says what would be written, and a file that fails does not stop the others`

`apps/web/tests/components/content-adding.test.ts`:

- `two pictures of one name stay two, each in its own article`
- `leave to replace ends when the row goes elsewhere, and is not the next one’s`
- `what is typed while it is published is a draft of the published article`
- `a picture whose name somebody took gets another with the next try`
- `another language is that of the file’s name and of the article’s own field`
- `no order of steps writes over a file without leave, or loses what was typed`: a random run

`apps/web/tests/components/content-files.test.ts`:

- `files dropped on the list become drafts, all saved with their pictures as one commit`
- `a name that is taken is asked about, and replacing keeps the date and the state`
- `leave to replace holds for one article as it was, and is asked for again after any change`
- `an article that is replaced is asked for the required field it lacks itself`
- `a required field that is empty is asked for, and the others are saved without it`
- `an article of the list opens as any other, and what was changed there is saved`
- `a document of Docs waits for the website, and goes where articles are`

`packages/cli/tests/content.test.ts`:

- `gladoffice content lists, reads and writes entries`
- `a new entry gets its name from the collection, or the path it is given`
- `a path that Hugo takes for the whole folder is refused, with the one to use`
- `--dry-run shows the file and commits nothing`
- `what cannot be written is refused, and nothing is committed`
- `a field inside a group is changed alone, and what cannot be changed stays at every depth`
- `a repository without .pages.yml, and no token, are named`
- `init shows what it found, writes it once, and never over a .pages.yml`

`apps/web/tests/components/content-publishing.test.ts`:

- `a build is followed every ten seconds until the article is on the website`
- `a token that reads no builds is asked for no more rights, and no second time`
- `no build within a minute, or no connection for ten, is no failure`
- `the panel closes by itself once all is said, but not while it is used`
- `two texts differ in their words, or in whole blocks`

`apps/web/tests/components/content-list.test.ts` and `content-entry.test.ts`, the page over the fake GitHub:

- `a website is chosen after a token was given, or written, and lists its entries`
- `a pasted token is tried at once`
- `a website that was opened is the first thing next time`
- `in the desktop app a person signs in and chooses a website, or gives a token instead`
- `the table sorts by its heads, stays chosen, and the search finds words`
- `new articles that no file has yet stand first, each with its own draft`
- `a draft whose file was deleted on GitHub stands in the list and opens`
- `an article that could not be read says so`
- `Back from an article far down goes to its row`
- `Back from an article finds the search, the filter and the order as they were`
- `an entry another person changed is not deleted, and its title says so`
- `what another person changed while a question is open is neither deleted nor renamed`
- `a picture another person replaced is shown anew, and not deleted unseen`
- `an address without a branch opens the default one, not the one that was open`
- `a link goes to the website or the mailbox that was typed, and without marked words its address is the text`
- `a save without a connection is said once, offers no report, and is unsaid by the next one`
- `a draft another tab wrote meanwhile stays when this tab only looked`
- `a save leaves the newer draft another tab wrote of the same article`
- `a save to a repository that took the name of the open one is refused, and nothing typed is lost`
- `a file that is a list stays one, whatever its fields are called`
- `a new entry keeps the file name that was typed, and opens as the saved one while its save runs`
- `a draft mark that is required is said for an article that is published at once`
- `a conflict names what differs in every language and in fields nobody configured`
- `covers are read four at a time and once`
- `Save draft, Publish, Update and Take off set the draft field, and nothing changed is nothing to do`
- `a publishing that failed leaves a draft a draft`
- `words of a list are written in one field, moved with the arrow keys, and saved as they stand`
- `a picture that is dropped into the text goes with the next save, and Undo takes it out`
- `the fields beside the text stand in groups called by what is in them`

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
- `a rename in letter case alone takes no number, and the same name again is no rename`
- `the drafts are there again after the repository was renamed on GitHub`
- `a duplicate and a new entry have drafts of their own`
- `a new entry takes the next name when another person has its own`
- `the next name gets what was published, not what was typed since`
- `a picture that was replaced by one with a longer name is not saved`
- `a text that should be in several languages in one file is shown and not changed`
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
- `a wide table and a long line of code move in their own frames on a phone`
- `the content manager works with the keyboard and at phone width`
- `every target of the content manager is 44 px high` (on a tablet)
- `what was typed right before the page is loaded anew is kept`
- `a form keeps its fields in their frames and its heading apart, and says a problem in red`
- `a source block is cut, copied and dragged whole, however new the selection is`
- `a website without .pages.yml opens with what was found`
