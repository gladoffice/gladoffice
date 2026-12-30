<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  let {
    kind,
    size = 28,
  }: {
    kind:
      | 'Comment'
      | 'CommentPrev'
      | 'CommentNext'
      | 'Comments'
      | 'TrackChanges'
      | 'Accept'
      | 'Reject'
      | 'Compare'
      | 'Accessibility'
      | 'Lock'
      | 'Book'
      | 'Undo'
      | 'Redo'
      | 'Pencil'
      | 'Trash'
      | 'Spellcheck'
      | 'Caret'
    size?: number
  } = $props()
  const ratio = $derived(kind === 'Undo' || kind === 'Redo' || kind === 'Caret')
  const stroke = $derived(
    kind === 'Caret'
      ? 2.6
      : ratio
        ? 1.5
        : ((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size,
  )
</script>

<svg
  width={size}
  height={size}
  viewBox={ratio ? '0 0 24 24' : '0 0 16 16'}
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  class:rb-caret-svg={kind === 'Caret'}
>
  {#if kind === 'Accessibility'}
    <circle cx="8" cy="3.2" r="1.3" />
    <path d="M 3 6.2 L 6.4 7 H 9.6 L 13 6.2 M 6.4 7 V 9.8 L 5 13.8 M 9.6 7 V 9.8 L 11 13.8" />
  {:else if kind === 'Comment'}
    <path d="M 2.99 3.91 h 10.01 v 6.83 h -5.46 L 4.81 13.46 v -2.73 h -1.82 z" />
    <path d="M 5.27 6.18 h 5.46 M 5.27 8.46 h 3.64" />
  {:else if kind === 'CommentPrev'}
    <path d="M 2.99 3.91 h 10.01 v 6.83 h -5.46 L 4.81 13.46 v -2.73 h -1.82 z" />
    <path d="M 9 5.5 L 7 7.33 L 9 9.15" />
  {:else if kind === 'CommentNext'}
    <path d="M 2.99 3.91 h 10.01 v 6.83 h -5.46 L 4.81 13.46 v -2.73 h -1.82 z" />
    <path d="M 7 5.5 L 9 7.33 L 7 9.15" />
  {:else if kind === 'Comments'}
    <path d="M 5.75 3.45 h 7.28 v 5.46 h -1.68" />
    <path d="M 2.99 5.75 h 8.19 v 5.46 h -4.1 L 4.81 13.5 v -2.29 h -1.82 z" />
    <path d="M 5.27 8.2 h 3.9" />
  {:else if kind === 'TrackChanges'}
    <path d="M4.92 3h4.62l1.93 1.93v8.09h-6.55z" />
    <path d="M 6.08 6.08 h 3.85 M 6.08 8 h 2.31" />
    <path d="M 8.38 12 12.31 8.08 l 0.92 0.92 -3.93 3.93 -1.39 0.46 z" fill="var(--surface)" />
  {:else if kind === 'Accept'}
    <path d="M 3.91 9.36 7.09 12.55 l 6.83 -7.28" />
  {:else if kind === 'Reject'}
    <path d="m4.5 4.5 9 9M13.5 4.5l-9 9" />
  {:else if kind === 'Compare'}
    <rect x="3" y="4.15" width="4.24" height="7.7" rx="0.62" />
    <rect x="8.77" y="4.15" width="4.24" height="7.7" rx="0.62" />
    <path d="M 6.46 8 h 3.08 M 8.46 6.92 9.54 8 l -1.08 1.08" stroke-width="1" />
  {:else if kind === 'Lock'}
    <rect x="4.27" y="7.17" width="7.47" height="6.23" rx="0.83" />
    <path d="M 5.93 7.17 V 5.51 a 2.07 2.07 0 0 1 4.15 0 v 1.66" />
    <circle cx="8" cy="10.07" r="0.83" fill="currentColor" stroke="none" />
  {:else if kind === 'Book'}
    <path
      d="M 8 4.09 C 6.96 3.3 5.22 2.95 3.22 3.13 v 9.05 c 2 -0.17 3.74 0.17 4.79 0.96 1.04 -0.78 2.78 -1.13 4.79 -0.96 V 3.13 c -2 -0.17 -3.74 0.17 -4.78 0.96 z"
    />
    <path d="M 8 4.09 v 9.05" />
  {:else if kind === 'Undo'}
    <path d="M5.91026 4L2.5 7.14791L5.91026 10.8205" />
    <path
      d="M3.96154 7.41028H15.1636C18.5169 7.41028 21.3646 10.1484 21.4953 13.5C21.6334 17.0416 18.707 20.0769 15.1636 20.0769H6.88384"
    />
  {:else if kind === 'Redo'}
    <path d="M18.0897 4L21.5 7.14791L18.0897 10.8205" />
    <path
      d="M20.0385 7.41028H8.83636C5.4831 7.41028 2.63537 10.1484 2.5047 13.5C2.36657 17.0416 5.29296 20.0769 8.83636 20.0769H17.1162"
    />
  {:else if kind === 'Pencil'}
    <path
      d="M10.9 2.9a1.1 1.1 0 0 1 1.56 0l.64.64a1.1 1.1 0 0 1 0 1.56L6.2 12l-3.1.9.9-3.1 6.9-6.9Z"
    />
    <path d="M9.6 4.2l2.2 2.2" />
  {:else if kind === 'Trash'}
    <path d="M3.11 4.89h9.79M6.4 4.89V3.73a.62.62 0 0 1 .62-.62h1.96a.62.62 0 0 1 .62.62v1.16" />
    <path d="M4.44 4.89l.62 7.39a.89.89 0 0 0 .89.8h4.09a.89.89 0 0 0 .89-.8l.62-7.39" />
    <path d="M6.75 7.11v3.56M9.25 7.11v3.56" />
  {:else if kind === 'Spellcheck'}
    <text
      x="1.4"
      y="8.5"
      font-size="7.5"
      fill="currentColor"
      stroke="none"
      font-family="Segoe UI, sans-serif">abc</text
    >
    <path d="M6 11.5 8.5 13.5 13 7.5" stroke-width="1" />
  {:else if kind === 'Caret'}
    <path d="M5.5 9.25 12 15.75l6.5-6.5" />
  {/if}
</svg>
