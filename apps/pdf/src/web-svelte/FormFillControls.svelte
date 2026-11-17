<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { StaticFormMark } from '@/app/forms/static-form-marks';
  let {
    labels,
    current,
    total,
    canNavigate,
    canFinish,
    canMark,
    busy = false,
    onPrevious,
    onNext,
    onFinish,
    onMark,
  }: {
    labels: {
      group: string;
      previous: string;
      next: string;
      finish: string;
      progress: string;
      check: string;
      cross: string;
    };
    current: number;
    total: number;
    canNavigate: boolean;
    canFinish: boolean;
    canMark: boolean;
    busy?: boolean;
    onPrevious(): void;
    onNext(): void;
    onFinish(): void;
    onMark(kind: StaticFormMark): void;
  } = $props();
</script>

<div class="form-controls" role="group" aria-label={labels.group} data-testid="form-fill-controls">
  <button
    type="button"
    onpointerdown={(event) => {
      if (event.button === 0) event.preventDefault();
    }}
    data-testid="forms-previous"
    data-command="forms-fill.previous"
    disabled={busy || !canNavigate || total === 0}
    onclick={onPrevious}>{labels.previous}</button
  >
  <span role="status" aria-live="polite" data-current={current} data-total={total}
    >{labels.progress}</span
  >
  <button
    type="button"
    onpointerdown={(event) => {
      if (event.button === 0) event.preventDefault();
    }}
    data-testid="forms-next"
    data-command="forms-fill.next"
    disabled={busy || !canNavigate || total === 0}
    onclick={onNext}>{labels.next}</button
  >
  <button type="button" data-testid="forms-finish"
    data-command="forms-fill.finish" disabled={busy || !canFinish} onclick={onFinish}
    >{labels.finish}</button
  >
  <button
    type="button"
    onpointerdown={(event) => {
      if (event.button === 0) event.preventDefault();
    }}
    data-testid="forms-check"
    data-command="forms-fill.check"
    disabled={busy || !canMark}
    onclick={() => onMark('check')}><span aria-hidden="true">✓</span> {labels.check}</button
  >
  <button
    type="button"
    onpointerdown={(event) => {
      if (event.button === 0) event.preventDefault();
    }}
    data-testid="forms-cross"
    data-command="forms-fill.cross"
    disabled={busy || !canMark}
    onclick={() => onMark('cross')}><span aria-hidden="true">✗</span> {labels.cross}</button
  >
</div>

<style>
  /* Two rows that fit the ribbon's fixed height: previous, progress, next; finish and marks. */
  .form-controls {
    display: grid;
    grid-template-columns: repeat(3, auto);
    align-items: center;
    justify-items: stretch;
    gap: 4px;
    padding-top: 2px;
    color: var(--text);
    font: 12px var(--font-ui);
  }
  button {
    height: 26px;
    white-space: nowrap;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: var(--space-1) var(--space-2);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--hover);
  }
  button:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
  [role='status'] {
    text-align: center;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
</style>
