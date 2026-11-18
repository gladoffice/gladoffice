<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets core

`@gladoffice/sheets-core` holds the grid-free spreadsheet rules that the Sheets editor
(`apps/sheets`) and the CLI (`packages/cli`, `gladoffice sheet apply`) share, so the two write
the same file. It is a core package ([architecture.md](../../docs/spec/architecture.md),
Environment-free core packages): no browser global, no UI framework. GladOffice code lives
here rather than in the upstream engine `packages/xlsx-gateway`, which it builds on.

## API

`@gladoffice/sheets-core/cf-scale-rules` ([sheets-agent.md](../../docs/spec/sheets-agent.md),
Icon sets and thresholds):

- `cfScaleRule(rule)`: an `add_conditional_format` color scale, data bar or icon set as the
  conditional-format rule model the editor installs and `xlsx-cf.ts` saves; thresholds default
  as Excel's dialog sets them.
- `iconSetConfigs(iconType, ascending, reverse)`: the editor's best-first icon chain from a
  file's ascending thresholds; the file reader and `cfScaleRule` both use it.
- `defaultIconThresholds(iconSet)`: Excel's even percent split.

The op schema and its threshold checks (`cfThresholdProblem`, `iconCount`) stay with the op
catalog in `xlsx-gateway/src/domain/workbook-dsl.ts`.

## Tests

```bash
bun run --filter @gladoffice/sheets-core test
bun run --filter @gladoffice/sheets-core typecheck
```

## Rules

- Pure functions over plain data: no Univer, no DOM, no Node API.
- Depends only on `@gladoffice/xlsx-gateway`; the gateway never imports this package.
