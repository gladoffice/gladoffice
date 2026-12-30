<!-- SPDX-License-Identifier: MIT -->

# foliate-js (vendored)

The e-book viewer's reader (docs/spec/viewers.md, E-book): EPUB, MOBI and KF8 (AZW3), FB2
and CBZ, and the paginated or scrolled view with its overlays.

- Source: https://github.com/johnfactotum/foliate-js, commit
  `78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01), MIT (`LICENSE`).
- Files copied: `LICENSE`, `view.js`, `epub.js`, `epubcfi.js`, `mobi.js`, `fb2.js`,
  `comic-book.js`, `paginator.js`, `fixed-layout.js`, `overlayer.js`, `progress.js`,
  `text-walker.js`, and from its `vendor/` folder `zip.js` (a build of @zip.js/zip.js
  2.8.22, BSD-3-Clause, `vendor/LICENSE-zipjs`; the licence file is the package's own,
  from npm). Its `fflate.js` was dropped on 2026-11-13: `view.js` now inflates with our
  own capped zlib over the repository's fflate (below).
- Left out: the PDF reader (`pdf.js` and PDF.js), search, read aloud, dictionaries, OPDS,
  footnotes, quote images, the demo reader and its UI.

Modifications (GladOffice, 2026-11-11):

- `view.js`: a PDF is not opened as a book (the PDF branch of `makeBook` and `isPDF`
  removed); `search()` and `initTTS()` reject instead of loading the modules left out.
- `paginator.js`, `fixed-layout.js`: the book's frames are sandboxed without
  `allow-scripts`, so a book's scripts never run (docs/spec/viewers.md, Untrusted
  content). Upstream adds `allow-scripts` only for a WebKit event bug (WebKit bug 218086).
- `view.js` (2026-11-13): a MOBI's font records inflate with our capped zlib
  (`src/unzlib.ts`, at most 32 MB) instead of fflate's `unzlibSync`, which grows without
  end (security review).
- `epub.js` (2026-12-30): a page loses its scripts and the addresses of its objects and embeds
  as it is read; Trusted Types refuse a remote address set there, which left the page blank.
- `comic-book.js` (2026-11-12): a comic's pages are told by their extension in any case
  (`PAGE01.JPG`, `.Png`); upstream compares lower-case extensions only.
- `mobi.js` (2026-12-17): an old MOBI's (`MOBI6`) pages go through a `transformTarget`
  `data` event before they become blob pages, as EPUB's do, so the viewer's frame
  stripping (`src/foliate.ts`) covers them too (area review).
- `mobi.js` (2026-12-23): so do a KF8 book's (AZW3) chapters; upstream sends only its
  resources through the event.
- `epub.js`, `fb2.js`, `mobi.js`, `paginator.js` (2026-12-30): every `parseFromString` and
  `innerHTML` takes its text through `trustedHtml` (docs/spec/architecture.md, Trusted Types).
  The parsed documents are inert, and the pages shown are cleaned as before.
