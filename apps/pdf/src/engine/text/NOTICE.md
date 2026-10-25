<!-- SPDX-License-Identifier: Apache-2.0 -->

# Notice

The files in this directory (except `pdfiumShim.ts`, `config.ts`, `session.ts`
and `NOTICE.md`) are derived from the `pdfTextEditor` module of
[Stirling PDF](https://github.com/Stirling-Tools/stirling-pdf)
(`frontend/editor/src/core/tools/pdfTextEditor`, commit `21b53c2`),
Copyright (c) Stirling PDF contributors, MIT License.

They were imported by `scripts/port-stirling.py` and then adapted:

- imports point at GladOffice's engine (`@/engine/text/...`),
- the Spring-backend charcode strategy was removed (client strategies only),
- `EditorDocument` borrows the document handle from `PdfDocument`,
- font sources (fallback font, installed fonts) come from `config.ts` instead of URLs and browser-only APIs.
