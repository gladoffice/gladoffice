<!-- SPDX-License-Identifier: Apache-2.0 -->

# gladoffice

`gladoffice` reads, creates and edits Word, Excel, PowerPoint, PDF, GladOffice
design (`.glad`), music, sound, picture, SVG, subtitle and plain text files from the
command line, and serves the same commands as an MCP server, so coding agents (Claude Code, Codex, Cursor,
Gemini CLI, …) can work on documents on disk. It runs the engines of the
[GladOffice](https://gladoffice.com) office suite in plain Node: no desktop app, no
account, no AI service.

## Install

Node 22.12 or newer.

```bash
npx -y gladoffice --version          # run without installing (with Bun: bunx gladoffice --version)
npm install -g gladoffice            # or put `gladoffice` on the PATH (with Bun: bun add -g gladoffice)
npx -y gladoffice setup              # connect the browsers and coding agents on this machine
gladoffice setup --remove            # take it away again
gladoffice verify-site https://gladoffice.com   # does the site serve exactly the released code?
gladoffice verify-site https://gladoffice.com --all --manifest gladoffice-web-manifest.txt
gladoffice login cloudflare          # sign in once in your browser; or: login github
gladoffice login                     # who is signed in
gladoffice logout cloudflare
gladoffice publish site.glad --cloudflare --name my-site   # your website design on the web
gladoffice publish site.glad --cloudflare --name my-site --account <id> --replace
gladoffice publish site.glad --github me/my-site           # or commit it to your GitHub repository
gladoffice publish site.glad --github me/my-site --branch main --astro --actions
gladoffice publish site.glad --github me/my-site --hugo
```

`gladoffice setup` registers, in one step, the browser extension's native host for every
browser found, the MCP server with every coding agent found and the two skills (below), and,
when run from the npx cache with no other `gladoffice` on the `PATH`, a `gladoffice` command
in `~/.local/bin`. Running it again changes nothing. It never replaces another vendor's
`gladoffice` entry or the desktop app's connector without `--force`; `--json` lists every
item with its status. `skill install` and `mcp install` (below) do one part each.

`gladoffice verify-site <url>` downloads the file list of the newest deployed release from
GitHub (`gladoffice-web-manifest.txt`, a SHA-256 per file) and every script, WebAssembly
module, style sheet and page of the app from the site, and compares them. It exits 2 when a
file differs or is missing. `--all` also checks pictures, fonts, data and the help, docs and
style pages; `--manifest <file>` takes a list you downloaded, for example one whose origin
`gh attestation verify` proved. It works on GladOffice's own sites and on a copy you host.

`gladoffice login github|cloudflare` signs you in for `publish` and `content`: it prints an address to open
in your browser (and GitHub's code to type in there) and waits. For GitHub, also choose the repositories
GladOffice may use, at `https://github.com/apps/gladoffice/installations/new`. The sign-in is kept in
`sign-in.json` in the settings folder, not encrypted, readable by you alone, and renews itself;
`gladoffice logout github|cloudflare` removes it and tells the service. `GITHUB_TOKEN` and
`CLOUDFLARE_API_TOKEN` win over it, for scripts and CI. Cloudflare's sign-in needs a browser on the same
computer. The MCP server has neither command: signing in is a person's act.

`gladoffice publish <file.glad> --cloudflare --name <name>` puts a website design on the web as a
Worker of static files in your own Cloudflare account and prints its address,
`https://<name>.<account>.workers.dev`. Anyone can open it. Sign in first, or set an API token in the environment
variable `CLOUDFLARE_API_TOKEN` (permissions: Workers Scripts, Edit, and Account Settings, Read); it is
never an argument. The file remembers its account, name and address, so the next time
`gladoffice publish <file.glad> --cloudflare` sends only what changed. `--account <id>` chooses among
several accounts; a Worker the file did not publish is written over only with `--replace`. The MCP
server has no such tool: putting something online needs a person.

`gladoffice publish <file.glad> --github <owner/repository>` commits the website to your own GitHub
repository instead and prints what connects it to Cloudflare, once; from then on each publish updates
the site. Sign in first, or set a fine-grained token for that repository (Contents, Read and write) in `GITHUB_TOKEN`.
`--branch` and `--folder` choose the place, `--astro` or `--hugo` commits the Astro or the Hugo
project instead of the HTML files, and `--actions` adds a GitHub Actions workflow that deploys with the repository's secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (the token then needs Workflows, Read and write,
too). A repository with other files is left alone: name a new folder in it.

```bash
gladoffice content list me/my-site                         # what the website holds
gladoffice content list me/my-site --collection posts --search "rye bread"
gladoffice content read me/my-site posts/bread.md --json   # its values, text and sha
gladoffice content write me/my-site posts/bread.md --values values.json --base <sha> --message "New title"
gladoffice content write me/my-site --collection posts --values new.json --dry-run
gladoffice content add me/my-site trip/*.docx notes.md --dry-run   # files as new articles, drafts
gladoffice content add me/my-site bread.docx --publish      # no draft
gladoffice content init me/my-blog --dry-run               # a .pages.yml for a website that has none
```

`gladoffice content list|read|write|add <owner/name>` works on the articles of such a website, or of any
repository with a `.pages.yml` (the format of Pages CMS), with the same sign-in or `GITHUB_TOKEN`. `list` shows the
collections, and with `--collection <name>` its entries; `read <path>` prints a file, with `--json` its
values and `sha` too; `write <path> --values values.json` commits the fields that JSON names and leaves
every other byte as it was. Without a path, `--collection` makes a new entry. `--base <sha>` refuses a file
that changed since you read it, and `--dry-run` prints the file instead of committing it. `add <files…>` makes
an article of each Word, HTML or Markdown file, with its pictures in the website's library, all in one commit:
drafts where the website has such a mark, unless `--publish`. It names what Markdown cannot hold (comments, colors,
columns, text boxes…), skips a file that lacks a required field (`--values` gives one for all files) and never writes
over an article without `--replace`. `init` writes
the `.pages.yml` of a website that has none (Astro, Hugo, Jekyll, Eleventy, Next.js and others): it finds the
folders with articles and says which fields they have; `--dry-run` prints it, `--collection posts,authors`
chooses, and one that is there is never written over. The MCP server has no such tool.

On Linux (glibc), macOS and Windows, x64 and arm64, npm also installs a small platform
package (`@gladoffice/cli-<os>-<arch>`), when the version has one for your system, with native
code for AVIF out, Trace image and MP3 out, the desktop app's, which is faster. AVIF files of
screenshots and graphics up to 2 megapixels still come from the WebAssembly encoder, which makes them smaller. Without one (Alpine and other musl systems, an install without optional packages, a
test version without the macOS packages) the same commands run their WebAssembly encoders. `GLADOFFICE_WASM_ONLY=1` always uses the WebAssembly ones.

## Usage

Every edit is the same loop: **read** (ids and indexes) → **apply** a batch
of ops → **check** → **re-read**. `gladoffice guide <domain>` prints the op
reference, generated from the same schemas `apply` validates against.
Search across domains with `gladoffice guide search "<words>"` or the MCP `guide`
tool's `query` parameter, then follow a match's guide call.

```
gladoffice info report.docx
gladoffice convert scan.pdf --to docx                       # pdf→docx/pptx/xlsx, csv/xls/xlsb/ods→xlsx, md→docx/html, docx→md/html, xlsx→csv
gladoffice convert scan.pdf --to txt --ocr-lang eng+deu     # scanned pages are read by OCR first (to docx, pptx, txt); --ocr-lang none skips it
gladoffice convert letter.dotm letter.docx                  # create a Word document from a template (.gladdoc keeps its macros)
gladoffice convert budget.xltm budget.xlsx                  # create an Excel workbook from a template (.gladsheet keeps its macros)
gladoffice convert data.csv --to xlsx --out out/data.xlsx --force
gladoffice convert book.xlsx --to csv --sheet Data          # one sheet's values (82000, 2027-01-31), UTF-8 BOM, CRLF
gladoffice convert book.xlsx --to csv --formatted           # the cell text as displayed (82,000 EUR), as the app's Save As
gladoffice convert book.xlsx --to pdf --sheet Summary       # one sheet; without --sheet every visible sheet
gladoffice convert preise.csv --to xlsx --region DE         # read 1,5 and 9.3.2016 as Germany writes them
gladoffice convert book.xlsx --to csv --region DE --formatted  # write 1,5 and 9.3.2016, fields split by ; as Excel there
gladoffice convert pairs.csv --to xlsx --delimiter comma    # pin the split: auto (default), comma, semicolon, tab
gladoffice convert prices.csv --to xlsx --decimal comma     # read 1,5 as 1.5: auto (default), point, comma
gladoffice convert notes.md --to docx|html                  # Mermaid/WaveDrom drawn in a local Chrome (below)
gladoffice convert report.docx --to md                      # GFM; images are dropped and counted
gladoffice convert report.docx --to zip                     # its pages as PNGs, in a local Chrome
gladoffice convert report.docx --to dotx                    # a Word template; .docm to .dotm, .potm and .ppsm to .pptm keep the macros
gladoffice convert poster.glad --to pdf|png|jpg             # the app's own exports in a local Chrome; also deck.pptx
gladoffice convert flyer.glad --to pdf --marks               # for a print shop: 3 mm bleed, crop marks and fold marks
gladoffice convert *.pdf --recipe stamp.recipe.json --out out/  # the steps and format of a recipe saved in Batch convert; without files: check it
gladoffice convert deck.pptx --to png --out shots --scale 1  # a file per page (<stem>-NN.png); --quality 1-100 for jpg (default 92; picture conversions 90)
gladoffice convert talk.glad --to pptx                       # a deck or design as PowerPoint, as the Export dialog writes it
gladoffice convert deck.pptx --to png --pages 2-4 --transparent  # only those pages, no background
gladoffice convert deck.pptx --to mp4 --seconds-per-page 3   # a deck as a video, 3 s a page
gladoffice convert deck.pptx --to glad                       # Slides' project file, in Node (also .pptm, .ppsx, .potx)
gladoffice convert plan.docx --to glad [--template <id>]     # a document's headings and lists as a presentation (also .md); --width 1080 --height 1920: for a phone
gladoffice convert data.csv --to glad                        # a table's numbers as slides with charts (also .xlsx, --sheet Data)
gladoffice convert deck.pptx --to site                       # a deck (or a .docx or .md) as a one-page website to edit further: deck-site.glad
gladoffice convert deck.pptx --to video                      # the same as a video to edit further: deck-video.glad
gladoffice convert film.glad --to deck                      # a video as a presentation, a slide a scene: film-deck.glad
gladoffice convert notes.md --to docx --embed-fonts all      # embed the GladOffice fonts it uses (or --embed-fonts Lora,Inter); also docs/slides apply, design write
gladoffice convert site.glad --to html                       # a website: its folder as site-html.zip (--html-format single: one file)
gladoffice convert site.glad --to html --exact               # pages with auto layout export at their fixed size
gladoffice convert deck.glad --to pptx --exact               # slides whose timeline clicks cannot carry become video clips
gladoffice convert site.glad --to astro                      # a website or app as an Astro project: site-astro.zip
gladoffice convert site.glad --to hugo                       # the same as a Hugo project: site-hugo.zip
gladoffice convert deck.pptx --to handouts                   # a deck's slide pictures and notes in Word: deck-handouts.docx
gladoffice convert clip.glad --to hyperframes                # a HyperFrames video composition (alias --to zip), not a website
gladoffice convert clip.glad --to remotion                  # a video as a Remotion project: clip-remotion.zip
gladoffice convert clip.glad --to mp4 --srt                 # the app's MP4 export in a local Chrome: sound, burned captions, subtitles-clip.srt beside (clip.srt with --no-captions)
gladoffice convert talk.glad --to mp4 --recording           # the talk recorded while presenting: its voice, slides and clicks
gladoffice convert clip.glad --to mp4 --fps 60 --resolution 720 --quality very-high --no-sound --no-captions
gladoffice convert clip.glad --to mp4 --run-code            # code elements you trust drawn frame by frame (sandboxed, offline); else posters
gladoffice convert deck.pptx --to gif                       # also webm, apng, webp, svg, docx, html, hyperframes, zip (slide PNGs)
gladoffice convert clip.mp4 --to gif --width 360 --fps 12 --start 2 --end 5   # a video file (mp4/webm/mov/m4v) as a GIF in a local Chrome: width 16-720 (480, never scaled up), 1-24 fps (15)
gladoffice convert voice.wav --to mp3 --bitrate 128          # and wav/flac→wav/flac/mp3/m4a [--bits 24], as `audio render` writes them
gladoffice convert song.gladmusic --to pdf --no-accompaniment   # and gladmusic→wav/mp3/m4a/flac/pdf/svg/png [--start 0 --end 30], as `music render` writes them
gladoffice export report.docx                               # every format the file can become, with the command that makes each
gladoffice export deck.pdf --to png                         # makes it: convert, or render / music render / audio render / svg export
gladoffice guide export                                     # every route (source → targets → command) and the batch categories

gladoffice guide slides                                     # op groups; `guide slides setText` for one op
gladoffice guide search "Wasserzeichen" --json              # ranked matches from the op and topic guides
gladoffice guide --query "autofit"                          # search using the query flag
gladoffice guide style ukiyo-e --lang fr                   # a visual style's brief: tone of copy, layout tendency, what to avoid
gladoffice guide style de-stijl --prompt --kind poster     # the style's full prompt, as the in-app AI gets it from style_prompt
gladoffice slides read deck.pptx [--slide 0] [--full] [--layouts] --units in --json   # ids, geometry, text, effective styles
gladoffice slides apply deck.pptx --ops edit.json [--dry-run] [--out copy.pptx] [--force]
gladoffice slides audit deck.pptx [--slide 0] --json        # overflow, off-slide, overlap, distorted pictures, with setTransform suggestions
gladoffice create --type pptx --ops deck.json --out deck.pptx
gladoffice create --type pptx --spec deck/pages --outline deck/outline.json --out deck.pptx --audit
gladoffice slides check deck/outline.json | deck/pages/03.json [--page 2]   # outline rules / build + audit one page file
gladoffice slides check deck.pptx --json                     # accessibility: no_slide_title, missing_alt_text, table_header, low_contrast, reading_order…
gladoffice slides replace deck.pptx --slide 2 --spec deck/pages/03.json

gladoffice create --type xlsx --from table.json --out book.xlsx   # 2-D array or {sheets:[{name,rows}]}; "=..." cells are formulas
gladoffice create --type xlsx --from data.csv --out data.xlsx --header --decimal comma
gladoffice sheet read book.xlsx [--sheet Data] [--range A1:D20] [--cols A,C:E] [--formats] --json
gladoffice sheet read data.csv --json                       # a CSV or TSV opens as the app opens it: one sheet named after the file
#   a formula without a cached value is evaluated by the local engine; a workbook with an array formula is not:
#   its formulas show what the file stores (none: empty), with one array_formulas_not_recomputed warning, and
#   sheet apply keeps those values, caches nothing and leaves the workbook to recalculate on open; a workbook the
#   engine cannot load (data tables, parts named by absolute paths) still reads, those cells empty, with a formula_not_evaluated warning saying why
gladoffice sheet apply book.xlsx --cells cells.json         # [{cell:"B2", value|formula, style?, sheet?}]
gladoffice sheet apply book.xlsx --ops ops.json [--dry-run] # workbook DSL (`gladoffice guide sheets`)
gladoffice sheet check book.xlsx --json                     # also mixed_types (stray text in a numeric column), text_numbers, broken_xml (a table, drawing or chart part Excel would repair), broken_package (no value can be changed), accessibility: missing_alt_text, sheet_name…
gladoffice sheet check book.xlsx --fail-on warning          # exit 5 on a warning or an error, for CI

gladoffice create --type docx --from report.md --out report.docx   # or --from fragment.html (restricted HTML)
gladoffice docs read report.docx [--range 0-9] [--html] [--full] [--comments] [--revisions] [--header-footer] --json
gladoffice docs apply report.docx --ops ops.json [--dry-run]   # target: {"id":"1A2B3C4D"} (docs read's id), blockIndexes, nodeType…
gladoffice docs check report.docx --json                    # also accessibility: missing_alt_text, fake_heading, table_header, low_contrast…, with the fixing op in suggest
echo '[{"op":"setDocumentInfo","title":"Q3 report","authors":[]}]' | gladoffice docs apply report.docx --ops -   # the file's Info (also sheet, slides, design; audio: a project's meta and a sound's tags, with album and date); read gives detail.info
gladoffice convert report.docx --to gladdoc --out report.gladdoc [--folder]   # a document kept in git (also: convert report.docx report.gladdoc/)
gladoffice gladdoc check report.gladdoc   # after a git merge: conflict markers, unknown fields, ids, with file and line
gladoffice convert book.xlsx --to gladsheet --out book.gladsheet [--folder]   # a workbook kept in git (also: convert book.xlsx book.gladsheet/)
gladoffice gladsheet check book.gladsheet [--reviewed]   # after a git merge: conflict markers with file and line, rows and formulas to review

gladoffice design create --blank 1080x1080 --name Launch --kind design --out launch.glad
gladoffice design create --kind video --blank 9:16 --out clip.glad   # a video (default 16:9); guide design video
gladoffice design create --data '{"file":"stays.xlsx","range":"A1:F9","kind":"race"}' --out stays.glad   # a chart film of a table (race, columns, line, ring)
gladoffice design create --template mobile-app-marigold-harbor-kitchen-g13102 --out app.glad   # a library id or a template .json
gladoffice design create --blank 1920x1080 --kind deck --design-md DESIGN.md --out deck.glad   # a project's DESIGN.md as the theme (also create --type pptx|docx)
gladoffice design read launch.glad [--page 0] --json         # pages, elements with ids, geometry, text, fills, {{fields}}
gladoffice docs read report.docx --texts --json             # every text with its id, to translate; write back with the op writeTexts (sheet, slides and design too; pdf with pdf_texts_write)
gladoffice design read deck.glad --masters [--page 0] --json  # a deck's slide master (page 0) and layouts, placeholders and slides on each
gladoffice design apply launch.glad --ops ops.json [--dry-run] [--out copy.glad]
gladoffice design check launch.glad --json                   # the template validator CI runs, and layout findings
gladoffice design check launch.glad --page 0 --overlay shots/  # a schematic of the page with the findings boxed
gladoffice design check launch.glad --brief brief.txt --json   # the design review's fact check against the user's words, and its measures
gladoffice design search "annual report" --kind deck [--category presentation] [--lang fr] [--limit 8] --json   # template ids with page roles and how many entries each page holds
gladoffice design pictures "coffee cup" [--orientation landscape] [--type painted] [--aspect 16:9] [--limit 8] [--previews] --json   # library pictures with local paths (with the image library)
gladoffice model3d search "race car" [--category vehicles] [--limit 5] --json   # 3D model library ids for addModel3d's "model:<id>" (with the model library: GLADOFFICE_MODEL_LIBRARY outside a checkout)
gladoffice design apply-template deck.glad --template <id> [--sample-content]   # an empty design (or with --sample-content, any) takes the template whole; one with content is refused
gladoffice design apply-template deck.glad --template <id> --template-page 2 [--page 0 --layout]   # one page of it: added, or its layout on page 0
gladoffice design apply-template deck.glad --template <id> --page 0 --layout   # the page of it that fits page 0's content best
gladoffice design write deck.glad --content slides.json [--template <id>]       # pages by role, laid out with a template
gladoffice design unpack launch.glad launch-src.glad   # the package as a folder to keep in git (a folder works wherever a .glad does)
gladoffice design pack launch-src.glad launch.glad [--force]   # the folder zipped back, the same bytes GladOffice writes

gladoffice music create --out song.gladmusic [--title Dawn] [--key "D major"] [--bpm 84] [--meter 3/4] [--chords "D | A7 | Bm G | D"] [--style ballad]
gladoffice music create --abc tune.abc --out tune.gladmusic [--title Dawn]   # a song from ABC notation
gladoffice music read song.gladmusic [--section a] --json    # summary + the score text the in-app AI reads
gladoffice music read song.gladmusic --timeline --json       # each played bar's start second, meter and tempo
gladoffice music apply song.gladmusic --ops ops.json [--dry-run] [--quiet] [--out copy.gladmusic]   # every op of the editor (`gladoffice guide music`)
gladoffice music check song.gladmusic --json
gladoffice music check song.gladmusic --sound   # rendered and measured too: LUFS, true peak, each track's level, silences
gladoffice music conform song.gladmusic --anchors anchors.json [--pulse 0.25] [--apply] --json   # a bar plan that puts the film's hits on downbeats
gladoffice music render song.gladmusic --out song.mp3 [--format wav|mp3|m4a|flac] [--bits 24] [--start 0 --end 30] [--tail]
gladoffice music render song.gladmusic --out stems/song.wav --stems [--include-muted]   # every track as its own file ("song 01 Piano.wav", …), of one length, before the master compressor and limiter
gladoffice music render song.gladmusic --out check.wav --reference take.wav [--mix score|both|reference]   # the reference recording (WAV or FLAC) at its offset and volume, or alone aligned to bar 1
gladoffice music render song.gladmusic --out score.pdf [--format pdf|svg|png] [--no-accompaniment] [--allow-missing-fonts]   # the notation; png needs a local Chrome; a PDF refuses lyrics no font draws unless allowed
gladoffice music harmonize song.gladmusic --section a [--bar 1 --to-bar 4] [--voice 1] --json   # chord suggestions, nothing written
gladoffice music search "irish jig" [--style world] [--mood happy] [--use video] [--tag wedding] [--instrument fiddle] [--place ireland] [--tempo quick] [--length short] [--loop] [--sort popularity] [--limit 5] [--lang fr]
gladoffice music open celtic-03 --out jig.gladmusic [--lang fr]   # a copy of a library piece, a song with its words in --lang when the library has them
gladoffice image read photo.webp [--part layers|selection|history|pixels|preview] [--preview seen.png]   # as the image editor's AI reads it, with a preview PNG to open
gladoffice image read receipt.jpg --ocr [--ocr-lang eng+fra] --json   # its text by OCR, each word with its pixel box, confidence and line
gladoffice image apply photo.png --ops ops.json [--out edited.psd]   # its ops (`gladoffice guide image`) as one batch
gladoffice image apply photo.png --ops caption.json --out captioned.png   # a `text` op: drawn here in GladOffice fonts
gladoffice image apply photo.webp --ops resize.json --out web.jpg --quality 85   # PNG JPEG WebP GIF TIFF PSD TGA BMP; JPEG, lossy WebP and BMP via a local Chrome
gladoffice image apply logo.psd --out logo.png --colors 64 --dither   # no ops: only converts; --lossless for WebP
gladoffice convert photo.jpg --to webp --quality 80        # png/jpg/webp/gif/psd/gladimage/tif/tga/bmp/avif→each other, the same save options
gladoffice convert poster.psd --to gladimage [--folder]    # the image editor's layered picture, to keep in git; image read and image apply take it too
gladoffice convert song.gladmusic --to musicxml|mid|abc      # and score.musicxml|.mxl|.mscz|.mid|.abc --to gladmusic
gladoffice audio read voice.wav --json                        # tracks, loudness, quiet stretches, sections (WAV, FLAC; MP3, M4A, Ogg with a local Chrome)
gladoffice audio apply voice.wav --ops ops.json [--dry-run] [--quiet] [--out voice.flac] [--bits 24]   # the Audio editor's ops (`gladoffice guide audio`)
gladoffice audio check voice.wav [--target -16] --json
gladoffice audio render voice.wav --out voice.mp3 [--format wav|flac|mp3|m4a] [--bits 24] [--bitrate 128]
gladoffice tts --text "Hello." --out hello.wav [--voice af_maple] [--speed 1.2] [--captions hello.srt]   # offline speech (Chinese, English), files from GLADOFFICE_TTS_DIR or a checkout (--voice robot, a machine's voice, needs none), word times in detail.words
gladoffice transcribe talk.mp4 [--out talk.srt|vtt|ass|txt|json] [--lang auto|zh|en…] [--model base|small] [--traditional]   # speech to text on this device (Whisper), files from GLADOFFICE_STT_DIR or a checkout
gladoffice translate report.docx --to fr [--from en] [--out rapport.docx]   # a translated copy of a .docx, .xlsx, .pptx or .glad, made on this device; files from GLADOFFICE_TRANSLATE_DIR or a checkout
gladoffice subtitles read film.srt [--from 12] [--count 50] --json   # .srt, .vtt, .ass, .ssa, .sbv, .ttml, .lrc: cues with ids and times in seconds
gladoffice subtitles apply film.srt --ops ops.json [--dry-run] [--out film.vtt]   # text and timing ops (`gladoffice guide subtitles`); then `subtitles check film.srt`
gladoffice audio render talk.wav --out parts/talk.flac --labels   # one file per range label: "talk 01 Intro.flac"…
gladoffice audio apply voice.wav --ops ops.json --out session.gladaudio [--folder]   # an Audio project: every track, clip and label, the sounds kept as they are
gladoffice audio unpack session.gladaudio session-src.gladaudio   # and `audio pack <folder> <file.gladaudio>`: the folder form to keep in git
gladoffice audio apply blip.gladsound --ops ops.json [--out blip.wav]   # a sound effect kept as its layers (insertSound, replaceSound), or its sound

gladoffice svg create --out walk.svg --width 800 --height 600 [--background '#ffffff'] [--force]   # a blank drawing of the SVG Vector editor
gladoffice svg read walk.svg [--ids leg,arm] [--time 500] --json   # artboard, layers, bones, IK and tracks (--ids: path data in full)
gladoffice svg apply walk.svg --ops ops.json [--dry-run] [--out copy.svg]   # every op of the SVG Vector editor (`gladoffice guide svg bones`); a plain SVG is imported
gladoffice svg assets "black cat" [--lang fr] [--limit 8] --json   # GladOffice SVG assets, any language: id, name, tags, style, aspect, path or bundle (with the SVG asset library)
gladoffice svg insert-asset walk.svg --asset <id> [--out copy.svg]   # one group of editable shapes, centred, at most 80 % of the artboard
gladoffice svg insert-asset film.glad --asset <id> --motion walk   # a ready motion of the asset (`svg assets` lists them): native parts that play it
gladoffice svg insert-asset poster.glad --asset <id> [--id <image-id> | --page 0 --width 400 [--x 120 --y 80]]   # an SVG picture: into an image element, or a new picture (centred unless --x/--y place its top left)
gladoffice svg export walk.svg --format png|webp|lottie|dotlottie --out walk.webp [--time 500] [--width 480 | --height 480 | --scale 2] [--background '#ffffff'|none] [--max-bytes 32768]   # a frame (local Chrome) or the animation
gladoffice svg export walk.svg --format pdf --out walk.pdf [--time 500]   # a vector PDF page the artboard's size (no browser)
gladoffice svg export icons.svg --format png|webp|pdf|optimized --ids home,bell --out part.png   # only these layers, cropped to what they draw; one artboard: what it shows
gladoffice svg export icons.svg --format png|webp|pdf|optimized --artboards --out icons/   # every artboard as a file named after it, in a folder or a .zip
gladoffice svg export walk.svg --format gif|apng|animated-webp|mp4|webm|frames --out walk.gif [--fps 24] [--scale 2]   # the animation (local Chrome); APNG (.apng or .png) and animated WebP keep transparency; frames: PNGs in a folder, or a .zip
gladoffice convert walk.svg --to pdf|gif|apng|mp4|zip   # the same exporters through convert (and the MCP convert tool)
gladoffice convert walk.svg --to webp --animated   # the animation as an animated WebP (without --animated: one frame)
gladoffice svg export walk.svg --format optimized --out walk.min.svg [--svgo '{"floatPrecision": 2, "plugins": {"removeTitle": true}}']   # a smaller plain SVG through SVGO, without the editor model (--svgo: JSON or a JSON file)
gladoffice convert walk.svg --to svg [--svgo options.json]   # the same Optimized SVG through convert and export

gladoffice text read src/app.ts [--range 10-40] [--max-lines 200]
gladoffice text apply src/app.ts --ops ops.json [--dry-run] # replaceLines, insert, replaceText, applyDiff, changeCase, sortLines, removeDuplicateLines, removeEmptyLines, trimLines
gladoffice text diff src/app.ts --from src/app.old.ts      # a unified diff from --from to the file
gladoffice text list . [--path src]                         # a project folder as Code & Text lists it
gladoffice svg apply walk.svg --ops ops.json --mode best-effort  # any apply: the valid ops apply, the rejected ones come back in detail.failures and detail.retry

gladoffice inspect report.docx [--json]                     # hidden data by category: properties, comments, tracked changes, hidden sheets/slides/text, notes, picture metadata…
gladoffice clean report.docx --remove comments,revisions,defaults [--out shared.docx]   # removes those categories (ids from inspect, defaults or all); tracked changes are accepted
gladoffice merge invoice-template.docx --data values.json --out invoice.docx [--on-missing error]
gladoffice merge letter.docx --data records.json --out letters.docx [--split --out 'letter-{n}.docx'] [--labels]   # an array of records: one docx, a section each, or one file each, or (--labels) a sheet of labels from the first table; Word's MERGEFIELDs are filled too; a table row naming {{items.x}} repeats (docs/spec/cli-merge.md)
gladoffice pdf read scan.pdf [--page 3 | --range 1-5] [--full] --json
gladoffice pdf read contract.pdf --with notes,bookmarks,security --find "Jane Doe" --json   # also links, images, attachments, sizes, decorations or all; matches = where the text is
gladoffice pdf apply form.pdf --ops ops.json [--out filled.pdf] [--dry-run] [--password pw]   # the PDF editor AI's ops (`gladoffice guide pdf`): fill and flatten form fields, insert another PDF's pages, rotate, delete, reorder, extract and split into files, redact text or areas, remove the metadata
gladoffice pdf apply scan.pdf --ops ocr.json --out searchable.pdf   # [{"op":"pdf_ocr","languages":["eng"]}]: OCR adds an invisible text layer, so the scan can be searched and copied
gladoffice ebook read novel.epub [--part toc | --part chapter:3] [--offset 20000] [--limit 20000]   # also .fb2; read-only viewers, capped, `next` = the offset of the rest
gladoffice email read message.eml --part body               # .eml or .msg: headers, body, attachments (names, sizes)
gladoffice notebook read analysis.ipynb [--part cells --offset 10]   # cells with source and text outputs
gladoffice calendar read team.ics                           # events (.ics) or contacts (.vcf) as JSON
gladoffice archive read bundle.zip [--part entry:docs/readme.txt]   # .zip .7z .tar .tgz .gz; a text entry up to 4 MB
gladoffice archive read bundle.zip --out unpacked/ [--part entry:pics/a.png --out a.png]   # extract every file, or one entry of any type
gladoffice email read message.eml --out attachments/        # save the attachments
gladoffice font read Font.woff2 [--part coverage]           # names, glyph count, scripts, axes; Unicode blocks
gladoffice guide viewers                                    # the viewer tools
gladoffice everyday calc --expression "(1299.90+45)*19%" [--locale de]   # exact; this and the next ones work all on this computer
gladoffice everyday percent --percent 20 --whole 49.90      # or --part and --whole, or --from and --to
gladoffice everyday loan --amount 250000 --rate 3.5 --years 30   # or --payment for --amount, --months for --years
gladoffice everyday units --value 5 --from mile --to km
gladoffice everyday zones --at "2027-03-15 09:00" --from "New York" --to "London,Asia/Tokyo"   # with a change of clocks close by
gladoffice everyday dates --from 2027-04-01 --add 10 --working --country DE --state BY   # or --to, --birth; without --working calendar days
gladoffice everyday holidays --country CN --year 2027       # a country or region, by code or English name; --state where they differ
gladoffice everyday qr_make --text https://example.com --out code.png [--level H] [--force]   # .svg or .png; or --wifi '{"name":"Cafe","password":"espresso"}', --contact '{…}'
gladoffice everyday qr_read --file photo.jpg                # what the codes say; an address is never opened
gladoffice guide everyday                                   # every function with its fields; --input <file|-> takes them as JSON
gladoffice convert novel.epub --to azw3                     # and md/docx→epub, msg→eml, eml/msg→pdf, ics/vcf→csv/xlsx, ipynb→py/html/pdf, fonts→ttf/otf/woff2, 7z/tar/tgz/gz→zip, srt↔vtt
gladoffice render scan.pdf --out shots/ [--page 3] [--scale 2] [--grid [--cols 4] [--tile 320]]   # PDF pages (PDFium)
gladoffice render deck.pptx --out shots/ [--page 0]   # slides or .glad pages (0-based, as slides read), drawn in a local Chrome
gladoffice convert report.docx --to pdf     # and xlsx→pdf: the editor's Export PDF in a local Chrome
gladoffice convert scan.png --to pdf [--dpi 300] [--page-size fit|a4|letter]   # a page the picture's size at its own dpi (else 96), or fitted on paper
gladoffice render report.docx --out shots/ [--markup all|none]   # Word or Excel pages, through that PDF
gladoffice render scan.pdf --out shots/ --rulers [--ruler-grid]   # coordinate rulers in points for an AI
gladoffice render clip.glad --out shots/ --time 2500   # one frame of a video at 2.5 s, its motion sampled
gladoffice render clip.glad --out shots/ --every 500   # a frame every 0.5 s and a contact sheet labelled with the times
gladoffice render clip.glad --out shots/ --around 2600 --step 100 --span 600   # an action strip around 2.6 s
gladoffice render clip.glad --out shots/ --every 250 --transitions   # frames inside a transition show it (default: each scene at rest)
gladoffice render clip.glad --out shots/ --time 1500 --run-code      # code elements drawn by their code at that moment (else posters)

gladoffice skill list
gladoffice skill install --dir ./skills --force
gladoffice mcp                                              # stdio
gladoffice mcp --http 3000 [--host 127.0.0.1] [--token secret]
gladoffice mcp install all                                  # or one agent: claude-code, codex, cursor, gemini, copilot, opencode, windsurf
gladoffice mcp list                                         # `mcp uninstall <agent>` removes the entry
```

3D models in designs, decks and videos work in every build: `design apply` takes
`addModel3d` (its `src` a model-library id as `model:<id>`, a `.glb` file or a GLB data URL)
and `setModel3dCamera` (a video's `turn` makes it a turning 3D clip); `render` and the
exports draw the model, and `model3d search` finds one in the model library. The commands
that read and edit a `.glb` file exist only in a CLI built with `GLADOFFICE_FEATURE_3D=on`
(`gladoffice help` lists what a build has).

`convert` to `site` or `video` lays a deck or a document out again as a website or a video,
without AI and without a browser. Hidden slides stay out, and speaker notes too unless `--notes`
asks for them. `convert` the new `.glad` to `html` or `mp4` for the finished files.

An MP4 (or WebM, GIF, APNG, WebP) export renders every frame in a local Chrome: about 15
s per second of 1080p30 film on a loaded desktop (the 2026-12-11 trial: 873 frames, 29 s
of film, in 444 s); the machine and the content change it. It reports its frames about
once a second: `frame n/N` on stderr, with `--json` one
`{"event":"progress","unit":"frame","done":n,"total":N}` line each on stdout before the
result, which is always the last line, and over MCP `notifications/progress` when the call
sends `_meta.progressToken`.

### Results and errors

Every command prints a short human summary, or one JSON object with `--json`:
`{ status, tool, summary, output_path?, warnings?, detail? }`, where `status` is `ok` or
`partial` and `tool` is the command path (`slides apply`; over MCP the tool's name). Errors
are `{ status: "error", tool, code, exit_code, message, suggestion?, detail? }`: `code` is
a stable string (`unknown_op`, `unknown_field`, `target_not_found`, `out_of_range`,
`unsupported`, `unavailable`, …), `suggestion` the next step (with `did you mean …?` for
one-typo mistakes), and the facts needed to retry are fields in `detail`: each rejected op
is an entry of `detail.failures` (`{ index, op, code, message, usage?, did_you_mean?,
field?, valid_range?, available?, needs?, run_in? }`). Never parse `message`.

Options take two dashes; `-o` is short for `--out` and `-h` for `--help`, and any other
`-x` is refused. A name that starts with a dash goes after `--`.

| Exit | Codes                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | ok, `partial` included                                                                                                                                                                                                                                                                                                                                      |
| `1`  | usage and rejected ops: `unknown_command`, `unknown_option`, `unknown_parameter`, `missing_argument`, `invalid_argument`, `invalid_json`, `invalid_usage`, `unknown_op`, `unknown_field`, `op_rejected`, `unresolved_placeholder`, `target_not_found`, `out_of_range`, `sheet_not_found`, `unsupported`, `file_open_in_app`, `live_refused`, `setup_failed` |
| `2`  | files: `file_not_found`, `invalid_file`, `newer_format`, `output_exists`, `not_writable`, `outside_allowed_roots`, `resource_limit`, `stale`                                                                                                                                                                                                                |
| `3`  | `conversion_failed`, `restart_required`                                                                                                                                                                                                                                                                                                                     |
| `4`  | not available in this installation: `unavailable`, `live_unavailable`                                                                                                                                                                                                                                                                                       |
| `5`  | a checker run with `--fail-on` found an issue at that level (the output is the success envelope)                                                                                                                                                                                                                                                            |

`unavailable` says what is missing in `detail.needs`: `browser` (a local Chrome, Chromium
or Edge), `app` (only the GladOffice app does it; `detail.run_in: "live_tab_execute"` when
the open app can), `model`, or `library:<templates|pictures|music|styles|models|svg-assets>`, with
`detail.install_hint` where there is one. `unsupported` is for what is never possible here
(a wrong file type, a route that does not exist). Checkers (`check`, `slides audit`) exit
0 with their findings and `detail.counts`. For CI, every checker takes `--fail-on
error|warning|info`: it prints its findings as always and exits `5` when one is at that
level or above (`detail.fail_on`, `detail.failed`), e.g.
`gladoffice sheet check book.xlsx --fail-on warning`. A prose next step is `detail.hint`;
`detail.next` is only ever a number, the offset of the rest of a capped read.

Every `apply` batch is strict by default (`--mode strict`: a rejected op writes nothing)
and reports every rejected op at once (as `--dry-run` does); `--mode best-effort` writes
what applied and answers `status: "partial"` with `detail.retry.indexes`, the ops to fix
and resend. In `image` and `audio`, whose ops act on what the ones before them left, it stops
at the first rejected op, and the ops after it are to be sent again with it. MCP `*_apply` tools take `mode: "strict" | "best-effort"`, and the ops inline
(`ops`) or from a file (`ops_file`). Canonical op names are camelCase except for PDF's
`pdf_`-prefixed names. The former Music and Sheets snake_case names (such as `add_track`
and `set_cell`) remain aliases. The answer lists alias uses in `detail.aliased` with the
canonical name.

### Formula engine limits (`sheet read`, `sheet apply`)

`sheet read` (for a formula with no stored result), `convert --to csv` and `sheet apply`
(for the formulas it writes, and to refresh the stored results of the others) calculate
with a small local engine, IronCalc 0.7.1. It does not implement everything Excel does. A
`.gladsheet` stores no results, so the engine calculates every formula in it. Excel and the
GladOffice Sheets editor use their own engines, and the editor computes most of the cases
below, so the same file shows the right result there (the file is marked to recalculate on
open).

| Case                                                                                                                         | What the engine answers                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A 3D reference as an argument, `=SUM(Sheet1:Sheet3!B2)`                                                                      | Stored result if present, otherwise blank, with a warning on read                                                                               |
| An array criterion, `=SUM(COUNTIFS(A1:A5,{"a","b"}))`                                                                        | not computed: `#NAME?`                                                                                                                          |
| `INDIRECT` of a table's column, `=SUM(INDIRECT("Items[Cost]"))` (a defined name and an address text work)                    | `#REF!`                                                                                                                                         |
| A reference to another workbook whose sheet name needs quotes, `='[1]Price list'!A1`                                         | `#REF!`; the values the file keeps for that workbook are not used, so `IFERROR(…,0)` and `IF(ISERROR(…),0,…)` over it answer their error branch |
| `GETPIVOTDATA`, `GROUPBY`, the `FORECAST.ETS` functions, the `CUBE` functions, `WEBSERVICE`, `RTD`                           | not implemented: `#NAME?`                                                                                                                       |
| `SUMPRODUCT` over a function's array result (`=SUMPRODUCT(ROW(A1:A3))`), a whole row or over 200,000 cells                   | not computed: `#NAME?`                                                                                                                          |
| A range compared or signed inside a function that takes arrays, `=MAX(-B1:B3)`, `=SUM(B1:B3>1)`                              | not computed: `#NAME?`                                                                                                                          |
| `REGEXTEST` with a pattern outside the subset both GladOffice engines share (look-around, back-references, `\b`, `(a+)+`, …) | not computed: `#NAME?` (`docs/spec/editors/spreadsheet.md`, Formula functions the headless engine adds)                                         |

`sheet apply` never writes the engine's results into an existing workbook. A batch that changes
values, formulas, rows, columns, sheets, names, tables, pivots, filters or links leaves
every formula of the workbook without its stored result and marks the workbook to
recalculate on open (`fullCalcOnLoad`), so Excel and GladOffice compute every result
themselves; a batch of styles or metadata only keeps every stored result byte for byte
(`docs/spec/editors/spreadsheet.md`, Formula results in the saved file). A program that
reads values without a formula engine (openpyxl, pandas) sees no result for those formulas
until a spreadsheet application saves the file again. A new workbook has them: `create`, and an
.xlsx converted from another format, store the engine's result for each formula it can compute
(`engine_values`; `formulas_without_value` counts the others), and Excel still recalculates on open. The formulas a batch writes are
checked with the engine: those it cannot calculate are listed in the `formulas_not_cached`
warning. A workbook that calculates manually (`calcMode="manual"`) keeps its mode and gets
the `manual_calculation` warning. A formula such as `=B2:B5*2` is saved as a dynamic array
so Excel can fill the cells below. Use `=@B2:B5*2` for one value. `sheet read` shows the
engine's answer only for a formula with no stored result.

The Sheets editor computes these itself, except the `FORECAST.ETS` functions, the `CUBE`
functions, `WEBSERVICE`, `RTD` and references to another workbook, which depend on an
outside source or an undocumented fit: for them it shows the result stored in the file. The
gaps are in IronCalc's formula engine, which GladOffice vendors with its own additions (LET,
HYPERLINK, FORECAST, FORECAST.LINEAR, REGEXTEST, SUMPRODUCT, element-wise comparisons, XIRR
over array constants; `packages/xlsx-wasm/vendor/README.md`); this table shrinks as fixes
land there or in an IronCalc release.

### Music (`.gladmusic`)

`.gladmusic` is the GladOffice music editor's score: sections of bars, notes
tracks and auto tracks that play patterns from the chord symbols, synthesized
instruments, a mix and a master; the file is UTF-8 JSON whose bars, notes and auto
patterns are compact strings, one per bar (the format, with its grammar and examples:
`docs/format/gladmusic.md`). `music read` prints the score as the in-app AI
reads it; `music apply` runs every op of the editor (notes, expression marks,
lyrics, clipboard, harmony, structure, tracks, sound, song; `guide music`) as
one batch (strict by default; `--mode best-effort`). `music read` prints each bar's chords and notes exactly as the file
writes them, and `setBarNotes` writes whole bars in that one notation, the file's event
grammar (`"C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1) | C5/2. r/4"`: `|` between bars, `r` a
rest, `C4+E4` a chord, `~` a tie, `4.` dotted, `@0.8` a velocity, `;` before each mark,
`v2:` before voice 2; a short bar is filled with rests, an overfull one is refused with
the beats left), and `paste` clips take note names and `"4"`-style
durations; `music render` writes WAV, MP3, M4A or FLAC with the editor's
synthesizer, or the notation as PDF, SVG or PNG as the editor prints it (the PDF's
words in the standard Times faces; PNG drawn in a local Chrome, Chromium or Edge).
Ogg (WebCodecs) is not available in the CLI. `convert` and `music create --abc`
take ABC notation. The library (`music search`, `music open`) is read
from `GLADOFFICE_MUSIC_LIBRARY` when it names one, else from our site (Libraries, below). `music search --sort` accepts
`default` (category order or search relevance), `popularity` (high to low), `name`
(localized A–Z), `author` (A–Z), `length` (short to long) and `tempo` (slow to fast).
MCP `music_library_search` accepts the same `sort` values. Classical pieces have
editorial popularity scores from 0 to 100; generated originals have 0.

#### Music with Claude Code or Codex

```bash
claude mcp add --transport stdio gladoffice -- npx -y gladoffice mcp   # or: gladoffice mcp install codex
```

Then ask, for example: _"Write a calm waltz in D for my video, 16 bars, and
give me an MP3."_ The agent calls `music_create` (`key: "D major"`,
`meter: "3/4"`, `style: "ballad"`, `chords`), `music_read` for the section ids,
`guide("music", "notes")` for the fields, `music_apply` with the melody
(`paste` a notes clip, `setLyrics`, `harmonize`), `music_check`, and
`music_render` to `waltz.mp3`. For ready-made music it calls
`music_library_search` (`mood: "calm"`, `use: "video"`) and
`music_library_open`. The same works without MCP:

```bash
gladoffice music create --out waltz.gladmusic --key "D major" --meter 3/4 --style ballad
gladoffice guide music notes
echo '[{"op":"setBarNotes","section":"a","bar":1,"notes":"F#5/2 E5/4 | D5/2."}]' \
  | gladoffice music apply waltz.gladmusic --ops - --json
gladoffice music check waltz.gladmusic --json
gladoffice music render waltz.gladmusic --out waltz.mp3
```

With the GladOffice app open, `live_connect` gives the agent the open music
editor instead: `live_tab_execute` with `music_apply` edits the open score, one
undoable step per batch.

### Sound (`.wav`, `.flac`, `.mp3`, `.m4a`, `.ogg`)

`audio read|apply|check|render` work on sound files with the Audio editor's
document and ops (`guide audio`: edit, level, repair, time, space, channels,
labels, tracks; times in seconds). `audio read` lists the tracks with their loudness, peak and quiet
stretches, never the samples; `audio apply` runs one batch (strict by default; `--mode best-effort`) and writes the
mix back (in place as WAV, FLAC or MP3, or `--out` with `.wav`, `.flac` or `.mp3`); `audio check` reports clipping,
loudness against `--target`, silence at the ends and DC offset; `audio render`
writes the mix as WAV, FLAC, MP3 (`--bitrate`, kbit/s, default 192) or M4A, or with
`--labels` one file per range label. A WAV keeps the labels as cue points. WAV and FLAC
open in Node; MP3, M4A/AAC, Ogg and Opus are decoded by the editor's own decoder in a
local Chrome, Chromium or Edge (without one: `unavailable`, convert to WAV or FLAC
first). `info` describes these files from their headers. MCP: `audio_read`, `audio_apply`, `audio_check`, `audio_render`.

Every audio command also takes the Audio editor's project, a `.gladaudio` file or folder
([docs/format/gladaudio.md](../../docs/format/gladaudio.md)): `read` lists its tracks (with
pan and colour) and clip ids, `apply` writes it back in its own form (a project of a newer
minor only with `--out`), `apply --out x.gladaudio [--folder]` makes one from a sound file
keeping the imported files' own bytes, `check` adds the project reader's warnings, and
`render` writes the mix with the project's title, artist, album, date and comment as tags.
`join` and `addTrack` take a project as its mix. `audio unpack <file.gladaudio> <folder>` and
`audio pack <folder> <file.gladaudio>` (MCP `audio_unpack`, `audio_pack`) turn one form into
the other, the same bytes back.

A `.gladsound` ([docs/format/gladsound.md](../../docs/format/gladsound.md)) is one sound effect
kept as synthesizer layers instead of samples. `audio read`, `apply`, `check` and `render` take it;
`audio apply` writes one when it holds nothing but that sound, and `audio render` makes a WAV, FLAC,
MP3 or M4A of it.

### Subtitles (`.srt`, `.vtt`, `.ass`, `.ssa`, `.sbv`, `.ttml`, `.lrc`)

`subtitles read|apply|check` (`guide subtitles`: cues, timing; times in seconds) edit a subtitle
file and leave everything the ops do not touch as it is, its encoding too. `subtitles apply --out`
with another extension writes that format and warns (`subtitle_losses`) about what it cannot hold;
`convert film.srt --to ass` turns every format into every other. `subtitles check` reports
overlaps, flashes, reading speed, long lines and times that cannot be. MCP: `subtitles_read`,
`subtitles_apply`, `subtitles_check`.

### Designs (`.glad`)

`.glad` is the project the GladOffice Design, Website & App, Slides and Video
editors save: a ZIP package (schema 6) with `document.json`, a JSON file per page under `pages/`
and the media under `media/` (the format: `docs/format/glad.md`). The same
package can be a folder of its entries, the form to keep in git: every design command, `info`,
`render`, `convert`, `export` and the `design_*` tools take a `.glad` folder where they take a
`.glad` file and write a folder back as a folder (only its changed files); `design unpack` and
`design pack` turn one form into the other. An element of a type this version does not
know is kept as it is and reported by `design check` as an `unknown_element` warning. A file
from a newer GladOffice of the same major (a higher `minor`) opens with the fields this
version does not know left out, with a `newer_minor` warning, and is never written back in place: `apply`, `apply-template` and
`write` refuse (`unsupported`) unless `--out` names another path. A malformed value the reader
reset is a `value_reset` warning (`design check` lists each with its file and path), and a
key inside a field that the format does not define (an animation's, a caption cue's) is kept
and reported by `design check` as an `unknown_field` warning. A file of a newer major (made
with a newer GladOffice) is refused with the `newer_format` error, `detail` naming its
`format`, `file_schema` and `app_schema`; every format gives it (`.glad`, `.gladdoc`,
`.gladsheet`, `.gladmusic`, the SVG model, the 3D scene). The
document's name is its own field, never the file's or folder's name. `design apply` takes a JSON array of ops, run in order on one
copy of the document (strict by default: one rejected op writes nothing; `--mode best-effort`):

| Op              | Fields                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `addElement`    | `page`, `element: { type: text\|shape\|image\|line, id?, x?, y?, width?, height?, …fields }`, `index?`                                |
| `updateElement` | `id`, `set: { field: value }` (not `id`, `type`, `children`)                                                                          |
| `removeElement` | `id`                                                                                                                                  |
| `setText`       | `id`, `text`                                                                                                                          |
| `setRichText`   | `id`, `paragraphs: [{ runs: [{ text, fontFamily?, fontSize?, fontWeight?, italic?, underline?, strike?, color?, letterSpacing? }] }]` |
| `setFill`       | `id` or `page`, `fill` (a color, or `{ type, angle, stops }`): shape fill, text color, line stroke or page background                 |
| `move`          | `id`, `x?`, `y?`, `dx?`, `dy?`                                                                                                        |
| `resize`        | `id`, `width?`, `height?`                                                                                                             |
| `addPage`       | `after?`, `duplicate?`, `background?`, `name?`                                                                                        |
| `removePage`    | `page`                                                                                                                                |
| `fillFields`    | `values: { Field: value }`, `page?` (fills `{{Field}}` placeholders)                                                                  |

The table shows common design ops. `gladoffice guide design` lists all groups and their fields.

Use `gladoffice guide design flyThrough` for the fly-through ops and
`gladoffice guide design fly-through-recipes` for examples of the six kinds. In the output of
`design read <file> --json`, look for `detail.flyThrough` on a deck or video and
`detail.flyThroughs` for website pages.

`page` is a 0-based index or a page id; an op given an element `id` and a `page` the element
is not on is refused with the element's look-alikes on that page, and `addPage` with
`duplicate` returns `copies` (original id → copy id). `resizeDocument` sets the page size and lays the content out again; `scaleContent: "whole"` scales
each page as one drawing. `setFold` folds
a design's pages as a leaflet (`roll`, `half`, `z`, `gate`, `accordion`, `cross`) and returns the
panels to place content in, as `design read --json` lists them. `design check` runs
the validator the GladOffice template library is held to (a font that is not a GladOffice font,
such as a device font, text overflow and off-page elements are warnings), then the
layout critic (overflow, overlap, contrast, small text, alignment, gaps, orphans,
pictures; `gladoffice guide design check`), its text measured with estimates; the app's `style`
check (a style's never list, docs/spec/stylepick.md 4.5) is not run here. Before a new
design, page or deck, `gladoffice guide design design` prints the full design guide (brief,
colour, type, composition, pictures, copy, review). Library templates come from our site
(Libraries, below); without a connection, pass a template `.json` path or start from `--blank`.

`design read` includes styled `paragraphs`. `setText` replaces them with text in
the box's base style; `setRichText` synchronizes styled runs and the plain-text
mirror. `fillFields` preserves styles when each placeholder fits inside a run.
A placeholder spanning runs uses the artboard's plain-text fallback.

### Word documents in git (`.gladdoc`)

A `.gladdoc` is a Word document as text files that a diff shows and git merges: one block
per line with an id at the left, comments, notes, styles and pictures as files of their
own. It is a ZIP file, or the same entries as a folder (`--folder`, or an output ending in
`/`), which is the form to commit. `convert` makes one from a .docx and goes back
(`--to docx`, or any target of a .docx). `docs read`, `docs apply` and `docs check` take a
`.gladdoc` file or folder as they take a .docx; `apply` writes it back in its form, keeps
the ids of unchanged blocks and, in a folder, writes only the files that changed (a `.git`
inside stays). The output's name is never written into the file, so renaming it changes no
byte. Merges are plain git: resolve a conflict in the `.gdt` lines, then run
`gladoffice gladdoc check`, which names each issue with its file and line and exits
non-zero while one is left. A file made by a newer GladOffice (a higher `minor`) reads, checks
(a `newer-minor` warning) and converts, but is read-only: `apply` and `convert --force` refuse to
write over it (`output_exists`); `--out <path>` writes the copy. `info` says `read_only`.

### Workbooks in git (`.gladsheet`)

A `.gladsheet` is an Excel workbook as text files that a diff shows and git merges: one
cell per line under a row id (the row number is the position), one file per cell style,
defined names one per line, the other parts as canonical XML. Cached formula results are not
stored. It is a ZIP file, or the same entries as a folder (`--folder`, or an output ending
in `/`), which is the form to commit. `convert` makes one from an .xlsx (an existing
`.gladsheet` output, with `--force`, gives its ids to the rows that survive) and goes back
(`--to xlsx`, the formulas calculated by the engine as `sheet apply` writes them, or any
target of an .xlsx). `sheet read`, `sheet apply` and `sheet check` take a `.gladsheet` file
or folder as they take an .xlsx; `apply` writes it back in its form, keeps the ids of the
rows and sheets that survive, records the row moves and positional references it wrote
(layout marks) and, in a folder, writes only the files that changed (a `.git` inside
stays); its `detail.gladsheet` says what it wrote and lists `review` issues left. Merges are
plain git, with no driver or settings: resolve a conflict in the `.gst` lines, then run
`gladoffice gladsheet check`. It names each issue with its file and line or its cells:
errors (the file is refused) and `review` issues (both branches moved rows of a sheet, or a
formula was written against rows the other branch moved: every formula either save wrote
into the moved rows is named) exit non-zero; warnings (repaired on read, or a `newer-minor`
file, which is read-only like a `.gladdoc` of a newer minor) alone exit 0. Once a person has checked the named rows and formulas,
`gladsheet check --reviewed` rewrites the file with the marks collapsed. `sheet check` on
a `.gladsheet` lists the package's issues first.

### Content for `design write`

`--content` is `{"topic"?, "pages": [page, …]}` (or the bare array), one page per
slide, website page or app screen, by role, never layout (`guide design write-content`
prints the whole format, from the schema the input is checked against). A page without a
`role` gets one by fixed rules, not from an AI:

- text fields: `role`, `brand`, `eyebrow`, `title`, `subtitle`, `date`, `time`,
  `location`, `body`, `cta` (a button's text), `price`, `quote`, `attribution`,
  `contact`, `footer`, `notes` (speaker notes);
- `ctaLink`: where the button goes, an `https:`, `mailto:` or `tel:` URL or `page:N`
  (the N-th page given, from 0); without it the template button keeps its page link
  only while its text names that page, else the link is dropped with the warning
  `link_dropped` (`detail.droppedLinks`);
- lists of strings: `bullets`, `nav` (link labels);
- `stats[]` of `{value, label}`: key figures;
- `items[]` of `{heading, body, price}`: cards, features, roadmap steps (the date is
  the `heading`), agenda entries, menu dishes or pricing tiers;
- `people[]` of `{name, title, body}`: `title` is the job title.

A field that is not one of these is ignored, so extra keys (`id`, `image`) do not stop
the write, but never silently: the result warns `unknown_field` and lists it in
`detail.ignored` (`field` with its path, `did_you_mean`, `message`), naming the one
meant (`people[0].role` → `title`, `items[0].title` → `heading`,
`items[0].description` → `body`). The result says what did not fit: `unplaced` (text
in the speaker notes, or on a page added for it outside a deck), `emptySections`
(template sections left without text), `requested` and `added` (pages added for
entries that did not fit); with any of the first two, or a check error, it is
`partial`. `check` counts errors, warnings and notes as `design check` does.

### Text files

`text apply` ops: `replaceLines { from, to, text }`, `insert { line, text }`,
`replaceText { find, replace, all?, regex? }` (exact, or a regular expression
with `regex`; unique unless `all`),
`applyDiff { diff }` (a unified diff; a hunk that moved is placed at the
nearest exact match of its context), and for all lines or those `from`..`to`:
`changeCase { case: upper|lower|title|sentence, language? }`,
`sortLines { language?, descending? }`, `removeDuplicateLines`,
`removeEmptyLines` and `trimLines`. `text read --json` has the file's words,
characters, sentences, paragraphs and reading time in `counts`. Line numbers are 1-based and live within
a batch. A file keeps its line ending, byte-order mark and final newline;
binary and UTF-16 files are refused.

### Not available outside the app

HTML→Word with its layout (`create --type docx --from page.html` reads the HTML by its meaning)
and the formats of the LibreOffice converter (.doc, .rtf, .odt, .ppt, .odp) need the GladOffice
app. `convert` answers `unsupported` with the routes that exist (`gladoffice guide export`).
A design's or deck's PDF, pictures, PowerPoint and website are the app's own exports run in a local Chrome, Chromium or Edge
(`convert`). `render` rasterizes PDF pages with PDFium, and draws PowerPoint slides and
GladOffice design pages with the editor's own renderer in a local Chrome, Chromium or Edge
(with the machine's fonts). A route that needs the browser and finds none answers
`unavailable` with `detail.needs: "browser"` (`CHROME_PATH` picks one; a path that is not there is named on stderr).

### Word and Excel to PDF

`convert report.docx --to pdf` and `convert book.xlsx --to pdf` open the file in the
GladOffice Docs or Sheets editor in a local Chrome, Chromium or Edge and write that
editor's Export PDF (the Docs pagination, the Sheets print layout); `render` of a .docx
or .xlsx rasterizes that PDF's pages. The page fetches nothing from the network: the
editor's files and the GladOffice fonts come from the package.

### OCR

Text recognition runs in this process, with no app and no browser: `pdf apply` with
`pdf_ocr` makes a scanned PDF searchable, `convert` of a scanned PDF to docx, pptx or txt
recognizes its scanned pages first, and `image read --ocr` gives a picture's words with
their boxes (MCP: `pdf_apply`, `convert`'s `ocr_lang`, `image_read`'s `ocr`). The 21
languages' data is not in the package: each language (0.4–3 MB) is downloaded once from
gladoffice.com, checked against the SHA-256 pinned in the package and kept in the cache
folder (`GLADOFFICE_CACHE_DIR`, else `~/.cache/gladoffice`, `~/Library/Caches/gladoffice` or
`%LOCALAPPDATA%\gladoffice\Cache`). Offline, set `GLADOFFICE_TESSDATA_DIR` to a folder
holding the `<lang>.traineddata.gz` files; nothing is downloaded then.

### Rare Chinese characters in a PDF

`pdf apply` embeds the fonts its texts need from the package. For Chinese characters of Unicode's
extensions B to F (such as 𠀀) it downloads one more font (18 MB) from gladoffice.com the first
time, says so, checks it as the OCR data above and keeps it in the same cache folder. Without a
connection the op that needs it is refused, and once downloaded it works offline, as every other
text does. `GLADOFFICE_LIBRARY_SITE=off` (Libraries, below) allows no such download: the
characters are drawn as □ and a `font_missing` warning names the font.

### Libraries

The template and music libraries are not in the package. `design search`, a library id in
`--template`, `music search`, `music open` and a library piece in a design download the files
they need from gladoffice.com's template and picture sites and keep them in the cache folder
(OCR, above), so a file is downloaded again only when it changed, and a kept one works
offline. Your search words and files are not sent: the search runs on your machine.
`GLADOFFICE_LIBRARY_SITE=off` allows no such download; the commands then answer `unavailable`
and the MCP server does not list their tools.

## MCP server

`gladoffice mcp` serves the commands as Model Context Protocol tools on stdio:

```bash
claude mcp add --transport stdio gladoffice -- npx -y gladoffice mcp
```

```json
{ "mcpServers": { "gladoffice": { "command": "npx", "args": ["-y", "gladoffice", "mcp"] } } }
```

`gladoffice mcp install <agent|all> [--dir <path>] [--force]` writes that entry
for you: the absolute `bin/gladoffice` of this installation (through `node` on
Windows, whose MCP clients spawn without a shell), or `npx -y gladoffice@1 mcp`
when it runs from the npx cache (the major is pinned; a prerelease such as
`1.0.0-alpha.1` pins its exact version, which a major's range leaves out). Config files: `~/.claude.json` (Claude Code;
`CLAUDE_CONFIG_DIR` honoured), `~/.codex/config.toml` (`CODEX_HOME`),
`~/.cursor/mcp.json`, `~/.gemini/settings.json`, `~/.copilot/mcp-config.json`,
`~/.config/opencode/opencode.json` and `~/.codeium/windsurf/mcp_config.json`.
Only the `gladoffice` key is touched; an entry of that name starting another
program is reported as `occupied` and left alone unless `--force`.

There is one tool per command verb, named `<command>_<verb>` (`docs_read`, `docs_apply`,
`sheet_apply`, `slides_audit`, `design_apply`, `design_templates`, `music_create`,
`text_apply`, `archive_read`, …), plus `info`, `convert`, `export`, `merge`, `render`,
`everyday`, `guide`, `style_prompt`, `create_docx` / `create_xlsx` / `create_pptx` (`create --type`),
the deck tools and `live_status` / `live_connect`; each parameter comes from the command's
own option list. Ops, cell lists, specs and Markdown are passed inline. The apply tools
name no op (`guide <domain>` lists them by group) and the model reads a group's fields
with the `guide` tool before its first op, so the tool list stays small: 77 tools and about
95 KB with every library, 74 tools and about 90 KB in the npm package, which has no
picture or SVG asset library (measured 2027-01-01; `tests/readme-mcp-size.test.ts`
fails when these numbers go stale). Without a
library its tools (`design_templates`, `design_pictures`, `music_library_search`,
`music_library_open`) are not listed and the server's instructions say so (without the
SVG asset library, `svg_asset_search` and `svg_asset_insert` are not listed either);
`features.libraries` tells which can be used (Stability, below). Every tool's schema is
closed (`additionalProperties: false`): a parameter the tool does not have is refused
with `unknown_parameter` and the closest name, and nothing runs. Two parameters that give
the same content (`create_docx` `markdown` and `html`; `create_pptx` `ops` and `spec`)
are refused together. `design_pictures` finds real pictures of the GladOffice picture
library with their local paths, for `slides_apply` `addPicture` or an image `src` in
`design_apply`, which also takes a path or a picture id and embeds the file.

Each result is the JSON envelope as the first content block and as `structuredContent`
(a partial batch's summary, download links and pictures follow it). The op references
are also resources: `gladoffice://guide/docs`, `…/sheets`, `…/slides`, `…/design`,
`…/text`, `…/music`, `…/svg`, `…/audio`, `…/image`, `…/pdf`, `…/subtitles`, `…/export`,
`…/slides/design`, `…/slides/spec`, `…/design/design`, `…/design/effects`,
`…/design/video-motion`, `…/design/video-explainer`, `…/design/video-recipes`,
`…/design/fly-through-recipes`, `…/design/keyframes`, `…/everyday` and `…/viewers`. A longer deck goes through `deck_start`,
`deck_page`, `deck_build` and `deck_replace`. `design_templates`, `design_apply_template`
and `design_write` are the template tools: write a presentation as content by role and
lay it out with a template from the catalogue.

`gladoffice mcp --http <port> [--host <addr>] [--token <secret>]` serves the same
tools over Streamable HTTP for clients on other machines: `PUT /files/<name>`
uploads a file and returns a URL, every path parameter also takes an http(s)
URL, and a tool that writes a file returns `output_url` plus the bytes when
small. Each MCP session's tools read and write only that session's own
directory, the uploads and any `GLADOFFICE_ALLOWED_ROOTS`; another session's
files are out of reach even by their absolute path. Behind a reverse proxy,
set `GLADOFFICE_TRUST_PROXY_HEADERS=1`.
Without `--token`, requests from a web page on another origin (any `Origin`
header that is not a loopback host) are refused, so a website cannot reach
the server through your browser.

## Live app (browser bridge)

`gladoffice live …` and the MCP `live_*` tools work in the GladOffice tab the user
has open (with the GladOffice browser extension) or in the desktop app, through the
same workspace control the in-app assistant uses (`docs/spec/browser-bridge.md`). The
user allows the connection once per page load.

```bash
gladoffice live status                                  # running apps and their pages, unnamed
gladoffice live tabs                                    # tabs_list
gladoffice live open ~/Reports/Q3.docx                  # open a file of this computer
gladoffice live inspect t1                              # the tab's own tools and text, and a look
gladoffice live run t1 apply_ops '{"ops":[]}' --look 5f0c21ab   # one of the tab's tools
gladoffice live save t1 ~/Reports/Q3.docx               # write it; the tab is saved
gladoffice live save t1 ~/Reports/Q3.odt --format odt   # a copy in another format
gladoffice live export t1 pdf ~/Reports/Q3.pdf
gladoffice live export t2 mp3 ~/Talk.mp3 --options '{"bitrate":128}'
gladoffice live open ~/Notes.md --editor docs           # File › Open with
gladoffice live call tab_undo_run '{"tabId":"t1"}' --app web --page-id 1234
gladoffice bridge-host                                  # started by the browser, not by you
```

Answers are JSON (`--json` wraps them in the usual envelope under `detail`); JSON
arguments may be `@file`. A refused call exits 1 with code `live_refused` and the
app's own code in `detail.app_code`; no running app, a declined connection or a closed
tab is `live_unavailable` (exit 4). The MCP `live_*` tools answer the same envelope. Each command is one connection, so each `live run` is its
own undo group (`tab_undo_run`).

An AI edits only what it has seen. `live inspect` answers with a `look`, and an edit by `live run`
needs it: `--look <id>`. Every `live run` answers with the look for the next one, so a chain of
runs needs one inspect. When the user changes something in between, the edit is refused and says
what changed: read it (a run of a reading tool with the same look), then edit. Two AIs on one
computer each have their own look.

`GLADOFFICE_LIVE_APP`, `GLADOFFICE_LIVE_PAGE` and `GLADOFFICE_LIVE_CLIENT` are the
defaults of `--app`, `--page-id` (and `live_connect`'s) and the client name the user
approves; `GLADOFFICE_LIVE_TOKEN`, the run token, goes in the hello as `client.token`. An
agent host sets them for the agent it starts (`bridge-host` also starts
the AI panel's local ACP agent, `src/live/agents.ts`, only as the extension resolved it from
the user's settings, and an npm `.cmd` wrapper on Windows as node and its script,
`src/live/npm-wrapper.ts`; docs/spec/ai-acp.md).

Over MCP, `live_status` lists the apps and tabs without asking the user and
`live_connect [app] [page_id]` connects, then adds one `live_<tool>` per control tool
(the live catalog, announced with `tools/list_changed`): `live_tabs_list`,
`live_tab_activate`, `live_tab_close`, `live_tab_playback`, `live_recent_list`, `live_templates_search`,
`live_music_library_search`, `live_music_library_open`, `live_document_new`,
`live_file_open`, `live_document_version_history`, `live_document_save`, `live_document_save_as`,
`live_document_export`, `live_document_mark_saved`, `live_undo`, `live_redo`,
`live_navigate`, `live_tab_inspect`, `live_tab_execute`, `live_tab_end_run`,
`live_tab_undo_run`, `live_find_control` and `live_show_control`; `live_tab_inspect` gives each
editor's own tools. `live_find_control { query }` finds where a control is (the editor's command
search, and the app's own top bar and Home) and `live_show_control { id }` opens what holds it
and spotlights it for the user, never running it. `live_file_open` takes a `path`; `live_document_save`,
`live_document_save_as` and `live_document_export` write the file to `path` (its
extension must match the delivered file) and mark the tab saved in its own format.
`live_tab_execute` answers the editor's output as text and its pictures as MCP image
blocks (compact JPEG, long side 1,280 px; `pictures: "full"` for the editor's own), and
`live_tab_inspect` the tab's tools apart from its document text. A page that is still
loading is tried once more. In a design (Design, Website & App, Slides) the tab's tools
include `measure_text` (a text's size before placing it), the `arrange` op (a row,
column or grid in a box), `renameDocument`, `picture_search` and `picture_replace` (the
GladOffice image library; nothing is generated) and the tab's `guide` with its
`fonts` topic (the in-app guide; the CLI `guide` has no fonts topic); `write_content`
splits pages whose lists outnumber the template's slots and lists what found no slot as
`unplaced`. The user allows a client once per page load, and the MCP server never connects
again by itself: after the tab reloads or the user disconnects, call `live_connect` again.
While the page uses its own AI it refuses the connection (`in-app-ai`); the user chooses
Outside AI in the AI panel first.

`gladoffice mcp install` also registers the native messaging host
`com.gladoffice.bridge` for every Chrome, Chromium, Edge, Brave and Firefox found
(Linux and macOS: manifest files; Windows: `HKCU` registry keys), with a launcher that
runs `gladoffice bridge-host`. `mcp uninstall` removes it once no coding agent has
gladoffice registered; `mcp list` shows it per browser.

## Agent skill

The package ships two agent skills, installed together:

- `skills/gladoffice/` teaches an agent the read → apply → check → re-read loop and every
  command. Its `SKILL.md` is short (under 10 KB: the loop, `guide`, the common commands,
  path rules and safety, and a table of reference files); the details sit in one reference
  file per domain beside it (`docs.md`, `sheets.md`, `slides.md`, `design.md`, `music.md`,
  `pdf.md`, `image.md`, `svg.md`, `audio.md`, `subtitles.md`, `text.md`, `viewers.md`, `everyday.md`, and
  `files.md`, `live.md`, `errors.md`), which an agent reads only when it works in that domain;
- `skills/gladoffice-design/` (`SKILL.md` and `guide.md`) is the GladOffice design skill:
  the design guide, style prompts, picture rules and the review loop with `render` and
  `design check` (docs/spec/ai.md, Design rules, The design skill).

`gladoffice skill list` shows the coding agents found and the version of each skill they
have; `gladoffice skill install <agent|all>` (or `--dir <skills directory>`) copies or
updates both folders, every file in them (an install is remembered in `settings.json` under gladoffice's
config folder, `GLADOFFICE_CONFIG_DIR` overrides it, so a hand-edited copy is not
overwritten without `--force`); `gladoffice skill path` prints the bundled `SKILL.md`
files. `gladoffice setup` installs both as well, and `setup --remove` removes both.

## Network

gladoffice runs on your machine as your own command, so it downloads a picture whose
http(s) URL you (or the agent you run) wrote in a spec or an op: `create_pptx` specs,
`docs apply`'s `insertImage`, `insertPicture`, `replacePicture` and `setWatermark`, and
`sheet apply`'s `addImage` (docs/spec/architecture.md). Only
http and https to public hosts (no loopback, private or link-local address, every redirect
checked again), at most 50 MB per picture (20 MB in a workbook) and 60 s per download, retries
included (a host name's lookup keeps the system's own limit); a picture that cannot be downloaded rejects only its op. A web address in a
`.glad` design stays a reference and is never fetched. The only other requests are the OCR
language data and the font for rare Chinese characters from gladoffice.com (OCR and Rare Chinese
characters in a PDF, above), library templates and music from its sites when
a command needs one (Libraries, above), the release list from GitHub and the site you name for
`verify-site`, Cloudflare's or GitHub's sign-in for `login` and `logout`, their API for
`publish`, GitHub's for `content`, and, in the MCP server's remote mode, the URLs a client
passes for its files.

## Path policy and audit log

- `GLADOFFICE_ALLOWED_ROOTS` (PATH-style list of directories) confines every file
  gladoffice reads or writes to those trees; symlinks are resolved first.
- `create` / `convert` and `apply --out` onto an existing file need `--force`;
  editing in place never does. Unknown options are rejected.
- Every command appends one JSON line to `cli-audit.jsonl` in gladoffice's config
  folder (the one `GLADOFFICE_CONFIG_DIR` overrides; rotated at 2 MB); `GLADOFFICE_AUDIT_LOG=<path>` moves it, `GLADOFFICE_AUDIT_LOG=off`
  disables it.

## Stability

- **API version.** `api` is an integer, separate from the package version: 1 since
  2026-11-19, 2 since 2026-12-24. It goes up with every breaking change to the tools, parameters, ops, fields,
  error and issue codes or result shapes listed below.
- **From Alpha on** (`1.0.0-alpha` and every later release) changes are additive and
  compatible. A rename goes through an alias: the old name
  keeps working and answers a `deprecated` warning for at least one release before it
  goes. The file formats follow the same rule: a newer minor opens read-only
  (docs/format/README.md, Status).
- **Inputs are closed, outputs are open.** An unknown parameter, option, op or field is
  refused (a typo never runs silently); a client must ignore result fields, warning codes,
  issue codes and error codes it does not know.
- **Promised in `detail`:** `failures`, `batch`, `retry`, `issues`, `counts`, `created`,
  `aliased`, `truncated` / `next`, `needs` / `install_hint` / `run_in`, and the envelope's
  `output_path`. Every other `detail` field is information that may change.
- **Breaking:** removing or renaming a tool, parameter, command, option, op, field, enum
  value, or error or issue code; changing a type, an index base or a unit; making an
  optional input required; changing a default so that something else is written; removing
  a promised result field.
- **Not breaking:** a new tool, command, optional parameter or field, a new input enum
  value, a new result field, a new warning code, a new alias, wording.
- **Reading it.** MCP `initialize` answers
  `capabilities.experimental.gladoffice = { api, features }`; `gladoffice --version
--json` gives `{ status, version, api, features }`; `guide` without arguments starts
  with the same facts (`detail.api` and `detail.features` with `--json`). `features` is
  `{ svg, model3d, video, browser, libraries: { templates, pictures, music, styles, svgAssets },
addons }`: the parts this build has, whether a local browser was found, the installed
  libraries and add-ons. A client built for a newer `api` checks it first: an older
  server refuses what it does not know.

Changes are listed in `CHANGELOG.md`. Building and testing the CLI from the GladOffice
repository is described in `packages/cli/DEVELOPING.md` there.
