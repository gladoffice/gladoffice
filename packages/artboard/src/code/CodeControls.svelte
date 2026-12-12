<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Braces, Pause, Play } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import SliderRow from '../components/toolbar/SliderRow.svelte'
  import { GHOST_BTN } from '../components/toolbar/shared'
  import IconBtn from '../components/ui/IconBtn.svelte'
  import Popover from '../components/ui/Popover.svelte'
  import { t } from '../i18n'
  import { editor } from '../store/editorStore.svelte'
  import type { CodeElement } from '../types'
  import { codeSrc, codeText, STARTERS } from './model'
  import { CODE_RUNTIMES, type CodeRuntime } from './protocol'
  import { codeDigest, isTrusted, trust, trustScript } from './trust.svelte'
  import {
    CLOCK_MAX,
    clockTime,
    codeClock,
    codeErrors,
    pauseClock,
    playClock,
    seekClock,
  } from './ui.svelte'

  /**
   * The Code popover (docs/spec/code-layer.md, 6): the script and Apply, the runtime, the
   * canvas's code clock, the poster time, the last error, and Run code for code from
   * another file.
   */
  let { el }: { el: CodeElement } = $props()

  const RUNTIME_LABELS: Record<CodeRuntime, string> = { canvas2d: 'Canvas 2D', webgl2: 'WebGL 2' }

  let draft = $state('')
  let shownFor = ''
  $effect(() => {
    // the text follows the element until the user types; Apply or another element resets it
    const key = `${el.id}|${el.src}`
    if (key !== shownFor) {
      shownFor = key
      draft = codeText(el.src)
    }
  })
  const changed = $derived(draft !== codeText(el.src))

  let digest = $state<string | null>(null)
  $effect(() => {
    const src = el.src
    void codeDigest(src).then((d) => {
      if (el.src === src) digest = d
    })
  })
  const untrusted = $derived(digest !== null && !isTrusted(digest))

  function edit(change: (element: CodeElement) => void, transient = false) {
    editor.updateElements(
      [el.id],
      (element) => {
        if (element.type === 'code') change(element)
      },
      { transient },
    )
  }

  async function apply() {
    const src = codeSrc(draft)
    await trustScript(src)
    edit((element) => {
      element.src = src
    })
  }

  function setRuntime(runtime: CodeRuntime) {
    if (runtime === el.runtime) return
    // the other runtime's starter replaces this one's, untouched; any other script stays
    const other = CODE_RUNTIMES.find((r) => r !== runtime)!
    const starter = draft === STARTERS[other] && !changed
    const src = starter ? codeSrc(STARTERS[runtime]) : el.src
    void (starter ? trustScript(src) : Promise.resolve()).then(() =>
      edit((element) => {
        element.runtime = runtime
        element.src = src
      }),
    )
  }

  /** Tab indents two spaces in the script, as a code editor's does */
  function indent(event: KeyboardEvent) {
    if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
      return
    event.preventDefault()
    const area = event.currentTarget as HTMLTextAreaElement
    area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end')
    draft = area.value
  }

  // the slider shows the clock while it plays
  let now = $state(clockTime() ?? 0)
  $effect(() => {
    if (!codeClock.playing) return void (now = codeClock.at ?? el.posterTime ?? 0)
    let raf = requestAnimationFrame(function tick() {
      now = clockTime() ?? 0
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  })
</script>

<Popover width={480}>
  {#snippet trigger(open)}
    <IconBtn label={t('Code')} active={open} data-code-controls data-command="code.Code">
      <Icon icon={Braces} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="options">
      {#if untrusted}
        <p class="notice" data-code-untrusted>
          {t('This code came from another file and has not run.')}
          <button
            type="button"
            class={GHOST_BTN}
            data-code-run
            data-command="code.Run code"
            onclick={() => digest && trust([digest])}>{t('Run code')}</button
          >
        </p>
      {/if}
      <textarea
        class="script"
        data-code-script
        aria-label={t('Script')}
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        rows="14"
        bind:value={draft}
        onkeydown={indent}></textarea>
      <div class="row">
        <button
          type="button"
          class={GHOST_BTN}
          data-code-apply
          data-command="code.Apply"
          disabled={!changed}
          onclick={apply}>{t('Apply')}</button
        >
        <div class="runtimes" role="group" aria-label={t('Runtime')}>
          {#each CODE_RUNTIMES as runtime (runtime)}
            <button
              type="button"
              class={GHOST_BTN}
              aria-pressed={el.runtime === runtime}
              data-code-runtime={runtime}
              data-command="code.runtime.{runtime}"
              onclick={() => setRuntime(runtime)}>{RUNTIME_LABELS[runtime]}</button
            >
          {/each}
        </div>
      </div>
      {#if codeErrors[el.id]}
        <p class="error" data-code-error>{codeErrors[el.id]}</p>
      {/if}
      <div class="row">
        <IconBtn
          label={codeClock.playing ? t('Pause') : t('Play')}
          data-code-play
          data-command="code.Play"
          onclick={() => (codeClock.playing ? pauseClock() : playClock())}
        >
          <Icon icon={codeClock.playing ? Pause : Play} size={15} />
        </IconBtn>
        <div class="grow">
          <SliderRow
            label={t('Time')}
            command="code.Time"
            display="{now.toFixed(1)} s"
            value={Math.min(CLOCK_MAX, now)}
            min={0}
            max={CLOCK_MAX}
            step={0.1}
            onChange={(value) => seekClock(value)}
          />
        </div>
      </div>
      <SliderRow
        label={t('Poster time')}
        command="code.Poster time"
        display="{(el.posterTime ?? 0).toFixed(1)} s"
        value={el.posterTime ?? 0}
        min={0}
        max={CLOCK_MAX}
        step={0.1}
        onChange={(value) =>
          edit((element) => {
            if (value > 0) element.posterTime = value
            else delete element.posterTime
          }, true)}
      />
    </div>
  {/snippet}
</Popover>

<style>
  .options {
    padding: 0.75rem;
    display: grid;
    gap: 0.5rem;
  }
  .script {
    width: 100%;
    box-sizing: border-box;
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 0.75rem;
    line-height: 1.45;
    tab-size: 2;
    white-space: pre;
    resize: vertical;
    padding: 0.5rem;
    border: 1px solid var(--border);
    border-radius: 0.375rem;
    background: var(--surface);
    color: var(--text);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .runtimes {
    display: flex;
    gap: 0.25rem;
    margin-left: auto;
  }
  .runtimes [aria-pressed='true'] {
    background: var(--color-brand-50);
    border-color: var(--accent);
  }
  .grow {
    flex: 1;
  }
  .notice,
  .error {
    margin: 0;
    font-size: 0.75rem;
  }
  .error {
    color: var(--danger);
    white-space: pre-wrap;
  }
</style>
