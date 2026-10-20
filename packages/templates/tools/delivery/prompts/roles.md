# Task: check the content roles of design templates

Every content element of a GladOffice template (poster, slide deck, website, app, card…) says what
it is with a `role`, so a template can be applied to the user's own content and its text
translated. A script inferred the roles of the templates in `input.json`. Check them on the renders
and list what is wrong.

`input.json` here is an array, one record per template: `id`, `category`, and `pages`, each with
`page` (the page id), `number` (1-based), `pageRole`, `render` (a PNG of the page with every role
drawn as a labelled outline, and the page role at the bottom right) and `elements`: every element
with `id`, `type`, `role` (absent = decoration), the box, and for text an excerpt and font size.
Look at every render.

Write `output.json` here: a JSON array of corrections, `[{ "template": "<id>", "page": "<page id>",
"element": "<element id>", "role": "<role>" }, …]`, only for elements whose role is wrong or
missing. `"role": null` takes a role away (the element is decoration). An empty array when
everything is right. Do not modify or create any other file. Do not run network commands.

## Roles

- Text: `title` (one per page: the main headline), `subtitle`, `eyebrow` (a small line above the
  title), `heading` (other big lines, section headings), `body`, `list` (one box of bullets or
  short parallel lines), `quote`, `attribution`, `stat` (a big number), `stat-label` (the words
  under a stat), `date`, `time`, `location`, `cta` (a button or call to action), `caption`, `label`,
  `nav`, `brand` (a brand or company name used as a mark), `contact`, `footer`, `price`, `name` (a
  person's name), `role-title` (a person's job title), `page-number`, `blank` (a write-in line of
  underscores). A calendar's day numbers are `date`, its weekday letters `label`; a phone status
  bar's clock is `time`.
- Media: `picture` (photos and empty photo frames), `logo`, `icon`, `chart`, `table`, `video`, `qr`.
- Structure: a group of repeated cards is `collection`, each card `item`; a website band group is
  `section`.

## Mistakes the script is known to make

- a resume's section heading taken for the `title`; a project line or a checklist's last item taken
  for a `footer`;
- one of two matching cards labelled `role-title` instead of `name`;
- a brand name taken for a `stat-label`, a place name for a `heading`.

Correct only clear mistakes; when two roles are both defensible, leave it.

## Before you finish

Check `output.json` with a small script: it parses, is an array, each entry has `template`, `page`,
`element` from `input.json` and a role from the lists above or `null`. Fix and rewrite if anything
fails.
