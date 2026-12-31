<!-- SPDX-License-Identifier: Apache-2.0 -->

# Exported websites and presentations

What is inside the HTML that GladOffice exports, and how your own CSS and scripts can work with it.

## Export

In the editor, use Export. From the command line:

```bash
npx -y gladoffice convert site.glad --to html
npx -y gladoffice convert site.glad --to astro
npx -y gladoffice convert site.glad --to hugo
npx -y gladoffice convert deck.glad --to html
```

- A website or an app exports as a ZIP file with one HTML file per page.
- `convert deck.pptx --to site` makes a one-page website of a presentation, `deck-site.glad`. Export
  that file for a page that scrolls instead of slides.
- `--to astro` writes a website as an Astro project, with each page's texts in a JSON file.
- `--to hugo` writes it as a Hugo project, with each page's texts in the front matter of its content file.
- A presentation or a design exports as one HTML file.

## The files of a website

| File           | Contents                                                                          |
| -------------- | --------------------------------------------------------------------------------- |
| `index.html`   | the first page; every other page is `<page name>.html`                            |
| `css/site.css` | the styles all pages share; `css/<page>.css` has a page's own                     |
| `js/site.js`   | the scripts of the pages, when they need any                                      |
| `tokens.css`   | the design's colours and fonts: `--color-1`, `--font-1`, `--page-width` and so on |
| `fonts/`       | the fonts, `fonts.css` that loads them, and each font's licence                   |
| `assets/`      | the pictures and videos                                                           |
| `README.md`    | the pages, colours and fonts of this export                                       |

The pages load nothing from another site, except embeds that you added yourself.

## The markup

Each element of the design is one HTML element with these attributes:

- `data-el-id`: the element's id in the `.glad` file.
- `data-el-type`: its type, such as `text`, `image`, `shape` or `group`.
- `data-name`: its layer name.
- `class="artboard-el artboard-<type>"`.

On a page with auto layout, a shape that is only the background of its frame becomes the frame's
own background and has no element.

A name can appear more than once. The id does not change when you export the design again, so
use the id in your own CSS and scripts:

```css
[data-el-id='hero-title'] {
  outline: 2px solid;
}
```

GladOffice writes most styles, such as size, position and font, on the elements themselves and on
the text inside them. To change such a property from a style sheet, select the element that has it
and add `!important`. To change a colour or a font everywhere, change it in GladOffice and
export again: the elements hold their own values and do not read `tokens.css`.

## Motion

- The exported page follows the visitor's reduced-motion setting, unless the design sets its own rule.
- A page with motion that runs for a long time shows a button that pauses it.
- The variables and functions of the script are internal and can change with any version.

## Presentations

One HTML file holds all the slides. Each slide is an element with the class `artboard-slide`, and
the current one also has `is-current`.

| Input                                                    | What it does                        |
| -------------------------------------------------------- | ----------------------------------- |
| Right or Down arrow, Space, Enter, Page Down, or a click | the next step, or the next slide    |
| Left or Up arrow, Backspace, Page Up                     | the previous slide                  |
| A click on the left 30 % of the window                   | the previous slide                  |
| Home, End                                                | the first or the last slide         |
| F                                                        | full screen on or off               |
| A swipe to the left or to the right                      | the next step or the previous slide |

A slide with a timeline plays by itself and waits at each pause point for the next step.

The address shows the slide: `deck.html#3` opens the third one.

When the slide changes, the page sends the event `gladoffice:slide` on `document`. Its `detail`
has:

- `from` and `to`: the slides' indexes, counted from 0. `from` is -1 for the first slide shown.
- `how`: `forward` or `back`.
- `hold(promise)`: the slide's animations wait until the promise ends.

This script writes the slide's number into the page's title. Put it in the `<head>`, so that it
also gets the event of the first slide:

```html
<script>
  document.addEventListener('gladoffice:slide', (event) => {
    document.title = `Slide ${event.detail.to + 1}`
  })
</script>
```

## Put a website online

1. Unpack the ZIP file.
2. Upload the folder to any web host that serves files. It needs no server program.
3. For a test on your computer, serve the folder, for example with `npx serve`. Some features do not
   work when you open the files directly.

- A form sends only to the address set in the website's settings. Without one, the page's
  security policy refuses to send it.
- Your changes to exported files are lost when you export again. Keep your own CSS and scripts in
  separate files.
