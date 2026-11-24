# Office corpus sources

Local test corpus of real Word (.docx) and Excel (.xlsx) files for GladOffice codec tests.
The files are never committed: `bun run corpus:fetch` puts them in `fixtures/corpus/` (see
README.md there). Files from the MPL, Apache, LGPL and GPL test suites below are for local
testing only; keep each source's licence in mind.

How files are classified (from `docProps/app.xml` and the zip itself):

- `docx/` and `xlsx/`: Application is Microsoft Office Word / Macintosh Word, or Microsoft Excel /
  Macintosh Excel / Excel Online, no generator signature (python-docx, docx4j, openpyxl, ...) in
  app.xml or core.xml, and the main XML part is well formed.
  `confidence` high = every zip entry is dated 1980-01-01 and `[Content_Types].xml` is first (the
  signature of an untouched Office save); medium = the Application string matches but the file was
  re-zipped or edited (hand-reduced test fixtures, files rewritten by a library).
- `other/docx/<class>/` and `other/xlsx/<class>/`: valid packages made by other applications
  (LibreOffice, WPS, Google, other Microsoft apps such as Outlook, generators, no app.xml, ...),
  or Word/Excel strings with a generator hint (`claims-ms-generator`), malformed XML, or fixtures
  from `fail` folders.
- Files over 20 MB, encrypted/legacy OLE2 files, macro-enabled and template packages, broken zips
  and duplicates (same SHA-256) are not copied: see `tools/rejects.tsv` and `tools/dupes.tsv`.
- The Application string can be copied by generators, so treat `confidence` as a hint, not proof.

Per-file data is in `MANIFEST.tsv` (columns: sha256, path, source, licence, application, appVersion, size, flags, kind, category, confidence, class, sourcePath, sheets, cells, chars, created, zip1980, url).

## Sources

### apache-poi
- URL: https://github.com/apache/poi (commit 87ae84d)
- Paths used: test-data/document, test-data/spreadsheet
- Licence: Apache-2.0
- Note: Apache POI test corpus; many files are bug-report attachments saved by Word/Excel
- Files scanned 483; kept: Word docx 93, Excel xlsx 279, other docx 21, other xlsx 52; duplicates 3; rejected 35

### open-xml-sdk
- URL: https://github.com/dotnet/Open-XML-SDK (commit 431ab05)
- Paths used: test asset folders holding .docx/.xlsx
- Licence: MIT
- Note: Open XML SDK validation and feature test files
- Files scanned 526; kept: Word docx 372, Excel xlsx 87, other docx 4, other xlsx 7; duplicates 53; rejected 3

### open-xml-powertools
- URL: https://github.com/OfficeDev/Open-Xml-PowerTools (commit 5881422)
- Paths used: TestFiles and other folders holding .docx/.xlsx
- Licence: MIT
- Note: Microsoft Open-Xml-PowerTools test files (WmlComparer, DocumentBuilder, formatting)
- Files scanned 853; kept: Word docx 701, Excel xlsx 54, other docx 12, other xlsx 0; duplicates 86; rejected 0

### tika
- URL: https://github.com/apache/tika (commit 39d27b4)
- Paths used: test-documents folders holding .docx/.xlsx
- Licence: Apache-2.0
- Note: Apache Tika parser regression documents (individual files may carry their own origin notes in the Tika repo)
- Files scanned 116; kept: Word docx 40, Excel xlsx 21, other docx 22, other xlsx 6; duplicates 19; rejected 8

### python-docx
- URL: https://github.com/python-openxml/python-docx (commit e454546)
- Paths used: tests/test_files and docs
- Licence: MIT
- Note: python-docx fixtures
- Files scanned 46; kept: Word docx 44, Excel xlsx 0, other docx 1, other xlsx 0; duplicates 1; rejected 0

### mammoth-js
- URL: https://github.com/mwilliamson/mammoth.js (commit 5171a90)
- Paths used: test/test-data
- Licence: BSD-2-Clause
- Note: mammoth.js conversion fixtures
- Files scanned 17; kept: Word docx 13, Excel xlsx 0, other docx 4, other xlsx 0; duplicates 0; rejected 0

### docx2python
- URL: https://github.com/ShayHill/docx2python (commit 66b1ae3)
- Paths used: tests/resources
- Licence: MIT
- Note: docx2python fixtures
- Files scanned 42; kept: Word docx 33, Excel xlsx 0, other docx 9, other xlsx 0; duplicates 0; rejected 0

### docx-templates
- URL: https://github.com/guigrpa/docx-templates (commit aa32997)
- Paths used: folders holding .docx
- Licence: MIT
- Note: docx-templates fixtures
- Files scanned 118; kept: Word docx 109, Excel xlsx 0, other docx 2, other xlsx 0; duplicates 7; rejected 0

### docxtemplater
- URL: https://github.com/open-xml-templating/docxtemplater (commit e1d61c6)
- Paths used: examples and folders holding .docx
- Licence: MIT OR GPL-3.0 (dual)
- Note: docxtemplater example documents (many are templates, some made by other generators)
- Files scanned 169; kept: Word docx 31, Excel xlsx 0, other docx 137, other xlsx 1; duplicates 0; rejected 0

### docxjs
- URL: https://github.com/VolodymyrBaydalka/docxjs (commit c533f38)
- Paths used: tests render-tests
- Licence: Apache-2.0
- Note: docx-preview render tests
- Files scanned 15; kept: Word docx 4, Excel xlsx 0, other docx 11, other xlsx 0; duplicates 0; rejected 0

### pandoc
- URL: https://github.com/jgm/pandoc (commit 30cb9fe)
- Paths used: test
- Licence: GPL-2.0-or-later
- Note: pandoc test suite; most docx fixtures are written by pandoc itself or edited, see application column
- Files scanned 156; kept: Word docx 3, Excel xlsx 1, other docx 143, other xlsx 8; duplicates 1; rejected 0

### phpword
- URL: https://github.com/PHPOffice/PHPWord (commit 6333936)
- Paths used: tests files
- Licence: LGPL-3.0
- Note: PHPWord fixtures
- Files scanned 25; kept: Word docx 7, Excel xlsx 0, other docx 18, other xlsx 0; duplicates 0; rejected 0

### npoi
- URL: https://github.com/nissl-lab/npoi (commit e80438a)
- Paths used: testcases folders holding .docx/.xlsx
- Licence: Apache-2.0
- Note: NPOI test cases (port of Apache POI tests)
- Files scanned 429; kept: Word docx 32, Excel xlsx 28, other docx 4, other xlsx 7; duplicates 345; rejected 13

### docx4j
- URL: https://github.com/plutext/docx4j (commit 836eab2)
- Paths used: folders holding .docx/.xlsx
- Licence: Apache-2.0
- Note: docx4j and xlsx4j test resources (many written by docx4j itself or hand reduced)
- Files scanned 2229; kept: Word docx 668, Excel xlsx 225, other docx 647, other xlsx 521; duplicates 168; rejected 0

### libreoffice-core
- URL: https://github.com/LibreOffice/core (commit 86090b9)
- Paths used: 70 qa data folders in sw, sc, chart2, oox, writerfilter, xmloff and others
- Licence: MPL-2.0
- Note: LibreOffice core regression files; many are from bug reports, saved by Word/Excel; some were hand reduced
- Files scanned 2867; kept: Word docx 1772, Excel xlsx 444, other docx 465, other xlsx 104; duplicates 54; rejected 28

### xlsxwriter
- URL: https://github.com/jmcnamara/XlsxWriter (commit 14f35b9)
- Paths used: xlsxwriter/test/comparison/xlsx_files
- Licence: BSD-2-Clause
- Note: Reference files saved by Excel 2007 or later for XlsxWriter comparison tests (charts, formats, formulas, tables, ...)
- Files scanned 1029; kept: Word docx 0, Excel xlsx 1013, other docx 0, other xlsx 0; duplicates 16; rejected 0

### rust-xlsxwriter
- URL: https://github.com/jmcnamara/rust_xlsxwriter (commit 4e121eb)
- Paths used: tests/input
- Licence: MIT OR Apache-2.0
- Note: Reference files saved by Excel for rust_xlsxwriter tests (shares many with XlsxWriter)
- Files scanned 1080; kept: Word docx 0, Excel xlsx 234, other docx 0, other xlsx 1; duplicates 845; rejected 0

### exceldatareader
- URL: https://github.com/ExcelDataReader/ExcelDataReader (commit 700813d)
- Paths used: test resources
- Licence: MIT
- Note: ExcelDataReader fixtures
- Files scanned 201; kept: Word docx 0, Excel xlsx 150, other docx 0, other xlsx 20; duplicates 1; rejected 30

### closedxml
- URL: https://github.com/ClosedXML/ClosedXML (commit 057f597)
- Paths used: test resources and Examples
- Licence: MIT
- Note: ClosedXML fixtures; Examples/ outputs are written by ClosedXML itself
- Files scanned 381; kept: Word docx 0, Excel xlsx 91, other docx 0, other xlsx 194; duplicates 94; rejected 2

### calamine
- URL: https://github.com/tafia/calamine (commit 93e2e6b)
- Paths used: tests
- Licence: MIT
- Note: calamine fixtures
- Files scanned 78; kept: Word docx 0, Excel xlsx 49, other docx 0, other xlsx 28; duplicates 0; rejected 1

### excelize
- URL: https://github.com/qax-os/excelize (commit 42210b6)
- Paths used: test
- Licence: BSD-3-Clause
- Note: excelize fixtures
- Files scanned 9; kept: Word docx 0, Excel xlsx 6, other docx 0, other xlsx 0; duplicates 0; rejected 3

### exceljs
- URL: https://github.com/exceljs/exceljs (commit 5bed18b)
- Paths used: spec data
- Licence: MIT
- Note: ExcelJS fixtures
- Files scanned 37; kept: Word docx 0, Excel xlsx 27, other docx 0, other xlsx 9; duplicates 0; rejected 1

### formulas
- URL: https://github.com/vinci1it2000/formulas (commit 0b14f8f)
- Paths used: test/test_files
- Licence: EUPL-1.1
- Note: formulas (Python) fixtures
- Files scanned 5; kept: Word docx 0, Excel xlsx 5, other docx 0, other xlsx 0; duplicates 0; rejected 0

### phpspreadsheet
- URL: https://github.com/PHPOffice/PhpSpreadsheet (commit f03bcf6)
- Paths used: tests/data
- Licence: MIT
- Note: PhpSpreadsheet fixtures
- Files scanned 295; kept: Word docx 0, Excel xlsx 241, other docx 0, other xlsx 50; duplicates 3; rejected 1

### opendata-ca
- URL: https://open.canada.ca/data/api/action (CKAN package_search, res_format DOCX/XLSX)
- Paths used: resource URLs on Government of Canada and related hosts (MANIFEST sourcePath holds each file URL)
- Licence: per file (CKAN license_id, mostly Open Government Licence - Canada)
- Note: Public documents and data tables published on the Canada open data portal
- Files scanned 263; kept: Word docx 147, Excel xlsx 87, other docx 1, other xlsx 16; duplicates 6; rejected 6

### opendata-uk
- URL: https://data.gov.uk/api/action (CKAN package_search, res_format DOCX/XLSX)
- Paths used: resource URLs on UK public-sector hosts (MANIFEST sourcePath holds each file URL)
- Licence: per file (CKAN license_id, mostly Open Government Licence v3)
- Note: Public documents and spreadsheets published on data.gov.uk
- Files scanned 107; kept: Word docx 43, Excel xlsx 62, other docx 1, other xlsx 0; duplicates 1; rejected 0

### opendata-au
- URL: https://data.gov.au/data/api/3/action (CKAN package_search, res_format DOCX/XLSX)
- Paths used: resource URLs on Australian public-sector hosts (MANIFEST sourcePath holds each file URL)
- Licence: per file (CKAN license_id, mostly CC-BY 4.0)
- Note: Public documents and spreadsheets published on data.gov.au
- Files scanned 218; kept: Word docx 95, Excel xlsx 96, other docx 6, other xlsx 18; duplicates 3; rejected 0

## Totals (unique by SHA-256)

| Folder | Files | confidence high | confidence medium |
|---|---|---|---|
| docx/ (Word) | 4207 | 3204 | 1003 |
| xlsx/ (Excel) | 3200 | 2853 | 347 |
| other/docx/ (labelled by class) | 1508 | - | - |
| other/xlsx/ (labelled by class) | 1042 | - | - |

Other-class counts: docx/claims-ms-generator=88, docx/generator=108, docx/libreoffice=346, docx/malformed=18, docx/ms-other=131, docx/no-app=761, docx/onlyoffice=3, docx/other-app=21, docx/wps=32, xlsx/claims-ms-generator=36, xlsx/generator=31, xlsx/libreoffice=115, xlsx/malformed=12, xlsx/ms-other=2, xlsx/no-app=824, xlsx/onlyoffice=5, xlsx/other-app=15, xlsx/wps=2

## Feature coverage: Word .docx (docx/), 4207 files (flag = number of files)

rsid 4079, bookmarks 2482, paraId 1547, tables 1194, customXml 895, shapes 838, pagebreak 830, numbering 802, headers 747, footers 746, fields 693, images 647, no-text 618, sdt 565, textboxes 483, commentsExt 411, pagenum 383, hyperlinks 381, sections 358, glossary 268, embeddings 249, comments 242, footnotes 231, del 224, ins 215, charts 197, gridspan 154, toc 118, vmerge 90, columns 79, omml 75, rtl 63, endnotes 58, sym 49, cjk 44, smartart 40, watermark 21, lineNumbers 14, ruby 7, altchunk 5, dropcap 2

Application and AppVersion: Microsoft Office Word 16.0000 x1928, Microsoft Office Word 14.0000 x963, Microsoft Office Word 15.0000 x692, Microsoft Office Word 12.0000 x522, Microsoft Macintosh Word 14.0000 x46, Microsoft Macintosh Word 15.0000 x38, Microsoft Office Word x13, Microsoft Macintosh Word 12.0000 x4, Microsoft Office Word 13.0000 x1

## Feature coverage: Excel .xlsx (xlsx/), 3200 files (flag = number of files)

fileVersion 3193, sharedStrings 1937, colWidths 1302, drawing 1287, pageSetup 1030, charts 934, formulas 525, calcChain 511, definedNames 432, customNumFmt 427, images 389, tables 364, headerFooter 357, tableParts 352, merges 295, sharedFormula 241, dxfs 235, formulaStr 155, legacyDrawing 151, hyperlinks 150, condFmt 147, pivots 141, richText 134, errorCells 120, comments 114, hiddenSheetRowCol 112, freezePane 95, autoFilter 94, protection 77, boolCells 69, inlineStr 63, dataValidation 59, dataConnections 43, externalLinks 41, chartsheets 39, arrayFormula 34, sparklines 34, hiddenSheets 31, date1904 30, outline 18, cjk 17, gradientFill 7, rtlText 6, slicers 1, rtl 1

Application and AppVersion: Microsoft Excel 12.0000 x1532, Microsoft Excel 16.0300 x1053, Microsoft Excel 14.0300 x254, Microsoft Excel 15.0300 x187, Microsoft Macintosh Excel 16.0300 x65, Microsoft Excel Online 16.0300 x60, Microsoft Macintosh Excel 12.0000 x18, Microsoft Macintosh Excel 14.0300 x12, Microsoft Excel x11, Microsoft Macintosh Excel 15.0300 x7, Microsoft Excel 3.0 x1

## Sources tried without usable files

- github.com/SheetJS/test_files: HTTP 403 (repository disabled for bandwidth); git.sheetjs.com needs a login.
- ONLYOFFICE/document-server-integration and CollaboraOnline/online: no .docx/.xlsx in the default branch.
- catalog.data.gov: the CKAN API route returned 404 (portal moved to a new API); data.gov.ie has only 9 DOCX datasets (not used).
- openpyxl (foss.heptapod.net): not cloned; files it writes claim "Microsoft Excel" and are classed `generator` anyway.

## Notes

- Dedupe is by SHA-256, first source in `tools/sources.json` order wins; later copies are in `tools/dupes.tsv`.
- Features are found by regular expressions on the XML (no parser), so they mean "the markup is present", not "renders correctly".
- `no-text` = the main part has no `w:t` text; `from-fail-dir` and `malformed-xml` files are routed to `other/`.
- Original shallow partial clones and downloads stay under `sources/<name>/` (open-data downloads: one directory per file).

