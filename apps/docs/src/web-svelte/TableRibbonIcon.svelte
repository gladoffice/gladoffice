<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain table glyph geometry from renderer/components/icons.tsx and table-icons.tsx in Svelte. -->
<script lang="ts">
  let {
    kind,
    size = 20,
    v = 'top',
    h = 'left',
  }: { kind: string; size?: number; v?: string; h?: string } = $props()
  const small = new Set([
    'TextDirection',
    'SplitTable',
    'DistributeRows',
    'DistributeColumns',
    'Gridlines',
    'InsertCells',
    'DeleteCells',
    'SelectCells',
    'CellMargins',
    'CellAlign',
  ])
  const width = $derived(
    ((small.has(kind) ? 1.25 : size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size,
  )
  const y = $derived(v === 'top' ? 5.2 : v === 'center' ? 7.2 : 9.2)
  const x1 = $derived(h === 'left' ? 4.4 : h === 'center' ? 5 : 5.6)
  const x2 = $derived(h === 'left' ? 4.4 : h === 'center' ? 6.1 : 7.8)
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={width}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  >{#if kind === 'TableDelete'}
    <rect x="3.26" y="3.62" width="8.03" height="7.3" rx="0.58" />
    <path
      d="M 3.26 6.03 h 8.03 M 3.26 8.51 h 8.03 M 5.96 3.62 v 7.3 M 8.58 3.62 v 7.3"
      stroke-width="1"
    />
    <path d="M 9.17 9.17 h 4.09 v 4.09 H 9.17 z" fill="var(--surface)" stroke="none" />
    <path d="m 9.97 9.97 2.63 2.63 M 12.6 9.97 l -2.63 2.63" stroke-width="1" />
  {:else if kind === 'AutoFit'}
    <rect x="3.1" y="4" width="9.8" height="8" rx="0.65" />
    <path d="M 6.35 4 v 8 M 9.65 4 v 8 M 3.1 8 h 9.8" stroke-width="1" />
    <path d="M 1.35 8 h 2.6 M 1.35 8 l 1 -1 M 1.35 8 l 1 1" />
    <path d="M 14.65 8 h -2.6 M 14.65 8 l -1 -1 M 14.65 8 l -1 1" />
  {:else if kind === 'RepeatHeader'}
    <rect x="3" y="3.45" width="8.8" height="9.1" rx="0.65" />
    <path d="M 3 6.2 h 8.8 M 3 9.35 h 8.8 M 7.4 3.45 v 9.1" stroke-width="1" />
    <path d="M 3.6 4.8 h 7.6" stroke-width="1.5" />
    <path d="M 11.35 10.15 a 2.15 2.15 0 1 1 -0.5 2.25" />
    <path d="m 10.2 10.15 1.3 -0.05 -0.35 1.22" />
  {:else if kind === 'TableProperties'}
    <rect x="2.85" y="3.2" width="7.7" height="9.6" rx="0.65" />
    <path d="M 2.85 6.4 h 7.7 M 2.85 9.6 h 7.7 M 6.7 3.2 v 9.6" stroke-width="1" />
    <path d="M 11.7 5.15 h 2.15 M 11.7 8 h 2.15 M 11.7 10.85 h 2.15" />
    <circle cx="12.35" cy="5.15" r="0.55" fill="currentColor" stroke="none" />
    <circle cx="13.15" cy="8" r="0.55" fill="currentColor" stroke="none" />
    <circle cx="12.65" cy="10.85" r="0.55" fill="currentColor" stroke="none" />
  {:else if kind === 'RowInsertAbove'}
    <path d="M 8 6.18 V 2.98 M 6.63 4.35 8 2.98 l 1.37 1.37" />
    <rect x="3.44" y="7.62" width="9.12" height="5.32" rx="0.61" />
    <path d="M 3.44 10.28 h 9.12 M 8 7.62 v 5.32" stroke-width="1" />
  {:else if kind === 'RowInsertBelow'}
    <rect x="3.44" y="3.06" width="9.12" height="5.32" rx="0.61" />
    <path d="M 3.44 5.72 h 9.12 M 8 3.06 v 5.32" stroke-width="1" />
    <path d="M 8 9.82 v 3.19 M 6.63 11.65 8 13.02 l 1.37 -1.37" />
  {:else if kind === 'ColInsertLeft'}
    <path d="M 6.18 8 H 2.98 M 4.35 6.63 2.98 8 l 1.37 1.37" />
    <rect x="7.62" y="3.44" width="5.32" height="9.12" rx="0.61" />
    <path d="M 10.28 3.44 v 9.12 M 7.62 8 h 5.32" stroke-width="1" />
  {:else if kind === 'ColInsertRight'}
    <rect x="3.06" y="3.44" width="5.32" height="9.12" rx="0.61" />
    <path d="M 5.72 3.44 v 9.12 M 3.06 8 h 5.32" stroke-width="1" />
    <path d="M 9.82 8 h 3.19 M 11.65 6.63 13.02 8 l -1.37 1.37" />
  {:else if kind === 'MergeCells'}
    <rect x="3" y="4.15" width="10.01" height="7.7" rx="0.62" />
    <path d="M 8 4.15 v 1.54 M 8 10.31 v 1.54" stroke-width="1" />
    <path d="M 4.46 8 h 2.31 M 5.77 7 6.77 8 5.77 9" />
    <path d="M 11.54 8 h -2.31 M 10.23 7 9.23 8 l 1 1" />
  {:else if kind === 'SplitCells'}
    <rect x="3" y="4.15" width="10.01" height="7.7" rx="0.62" />
    <path d="M 8 4.15 v 7.7" stroke-width="1" />
    <path d="M 6.92 8 h -2.31 M 5.61 7 4.61 8 l 1 1" />
    <path d="M 9.08 8 h 2.31 M 10.39 7 11.39 8 l -1 1" />
  {:else if kind === 'RowDelete'}
    <rect x="3.02" y="3.44" width="9.96" height="9.13" rx="0.66" />
    <path d="M 3.02 6.51 h 9.96 M 3.02 9.49 h 9.96" stroke-width="1" />
    <path d="m 6.01 6.92 3.98 2.16 M 9.99 6.92 6.01 9.08" />
  {:else if kind === 'ColDelete'}
    <rect x="3.44" y="3.02" width="9.13" height="9.96" rx="0.66" />
    <path d="M 6.51 3.02 v 9.96 M 9.49 3.02 v 9.96" stroke-width="1" />
    <path d="m 6.92 6.01 2.16 3.98 M 9.08 6.01 6.92 9.99" />
  {:else if kind === 'BorderAll'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.42" />
    <path d="M 3.02 8 h 9.96 M 8 3.02 v 9.96" />
  {:else if kind === 'BorderOuter'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.42" />
    <path
      d="M 3.02 8 h 9.96 M 8 3.02 v 9.96"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
  {:else if kind === 'BorderInner'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 8 h 9.96 M 8 3.02 v 9.96" />
  {:else if kind === 'BorderNone'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path
      d="M 3.02 8 h 9.96 M 8 3.02 v 9.96"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
  {:else if kind === 'BorderTop'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 3.02 h 9.96" />
  {:else if kind === 'BorderBottom'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 12.98 h 9.96" />
  {:else if kind === 'BorderLeft'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 3.02 v 9.96" />
  {:else if kind === 'BorderRight'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 12.98 3.02 v 9.96" />
  {:else if kind === 'BorderInsideH'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 8 h 9.96" />
  {:else if kind === 'BorderInsideV'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 8 3.02 v 9.96" />
  {:else if kind === 'BorderDiagonalDown'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 3.02 L 12.98 12.98" />
  {:else if kind === 'BorderDiagonalUp'}
    <rect
      x="3.02"
      y="3.02"
      width="9.96"
      height="9.96"
      rx="0.42"
      stroke-width="1"
      stroke-dasharray="1.5 1.7"
      opacity="0.55"
    />
    <path d="M 3.02 12.98 L 12.98 3.02" />
  {:else if kind === 'Shading'}
    <rect x="2.99" y="3.44" width="10.01" height="9.54" rx="0.46" />
    <path
      d="M 2.99 7.7 7.25 3.44 M 2.99 11.9 11.45 3.44 M 5.5 12.98 13 5.48 M 9.2 12.98 13 9.18"
      opacity="0.55"
    />
  {:else if kind === 'TextDirection'}
    <rect x="2.5" y="2.9" width="11" height="10.2" rx="0.7" />
    <path d="M 5.2 10.6 V 5.4 M 5.2 5.4 L 6.9 10.6 M 5.2 5.4 L 3.5 10.6 M 4.1 8.9 h 2.2" />
    <path d="M 9.6 5 v 6 M 9.6 11 l -1.4 -1.4 M 9.6 11 l 1.4 -1.4" />
  {:else if kind === 'SplitTable'}
    <path d="M 2.5 2.9 h 11 v 4 h -11 z M 2.5 9.4 h 11 v 4 h -11 z M 8 2.9 v 4 M 8 9.4 v 4" />
    <path d="M 1.6 8.15 h 12.8" stroke-dasharray="1.6 1.4" />
  {:else if kind === 'DistributeRows'}
    <rect x="2.5" y="2.9" width="11" height="10.2" rx="0.7" />
    <path d="M 2.5 6.3 h 11 M 2.5 9.7 h 11" />
    <path d="M 14.8 4.2 v 7.6 M 14.1 4.9 l 0.7 -0.7 l 0.7 0.7 M 14.1 11.1 l 0.7 0.7 l 0.7 -0.7" />
  {:else if kind === 'DistributeColumns'}
    <rect x="2.5" y="2.9" width="11" height="10.2" rx="0.7" />
    <path d="M 6.2 2.9 v 10.2 M 9.8 2.9 v 10.2" />
    <path d="M 4.2 14.8 h 7.6 M 4.9 14.1 l -0.7 0.7 l 0.7 0.7 M 11.1 14.1 l 0.7 0.7 l -0.7 0.7" />
  {:else if kind === 'Gridlines'}
    <rect x="2.5" y="2.9" width="11" height="10.2" rx="0.7" stroke-dasharray="1.5 1.3" />
    <path d="M 8 2.9 v 10.2 M 2.5 8 h 11" stroke-dasharray="1.5 1.3" />
  {:else if kind === 'InsertCells'}
    <path d="M 2.5 2.9 h 7 v 10.2 h -7 z M 2.5 8 h 7 M 6 2.9 v 10.2" />
    <path d="M 12.6 6 v 4 M 10.6 8 h 4" />
  {:else if kind === 'DeleteCells'}
    <path d="M 2.5 2.9 h 7 v 10.2 h -7 z M 2.5 8 h 7 M 6 2.9 v 10.2" />
    <path d="M 11.2 6.6 l 2.8 2.8 M 14 6.6 l -2.8 2.8" />
  {:else if kind === 'SelectCells'}
    <rect x="2" y="2.5" width="12" height="11" rx="1" />
    <path d="M2 6.2h12M2 9.8h12M6 2.5v11" />
    <rect x="2" y="6.2" width="12" height="3.6" fill="currentColor" opacity="0.35" stroke="none" />
  {:else if kind === 'CellMargins'}
    <rect x="2" y="2.5" width="12" height="11" rx="1" />
    <rect x="4.6" y="5" width="6.8" height="6" stroke-dasharray="1.6 1.2" />
  {:else if kind === 'CellAlign'}<rect x="2.5" y="2.9" width="11" height="10.2" rx="0.7" /><path
      d={`M ${x1} ${y} h 6 M ${x2} ${y + 1.8} h 3.8`}
    />{/if}</svg
>
