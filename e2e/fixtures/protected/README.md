<!-- SPDX-License-Identifier: Apache-2.0 -->

# Password-protected fixtures

`book.xlsx` and `deck.pptx` are `packages/xlsx-wasm/tests/fixture.xlsx` and
`fixtures/generated/chart-deck.pptx`, encrypted by GladOffice's own code: the `encrypt` of
`decryptDocx` on `packages/docs-core/tests/fixtures/encrypted/agile.docx`
(`@gladoffice/docs-core/docx-crypto`), so all three have the same password. Used by
`e2e/web/protected-office-files.spec.ts`.

`excel-own.xlsx` is `fixtures/blank/blank.xlsx` under Excel's own password, `VelvetSweatshop`,
encrypted by the same code. Used by `apps/docs/tests/protected-file.test.ts`.
`excel-own-hidden-data.xlsx` is `packages/ooxml-repair/tests/fixtures/hidden-data.xlsx` under the
same password. Used by `e2e/web/office-hidden-data.spec.ts`.
