<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The desktop app's quick bar (docs/spec/desktop.md, Quick bar and file manager menus): a
  // combobox over the entries, the conversion's progress and its results.
  import { tick } from 'svelte'
  import { platform } from '@gladoffice/platform'
  import { isComposing } from '@gladoffice/ui/composing'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { loadConvertEngine, type ConvertEngine } from '../convert-engine'
  import { choiceFor, listFile, targetName, type Listed } from '../convert-plan'
  import { gladExportKind } from '../glad-export-kind'
  import { saveFormatLabel } from '../save-format-label'
  import { settingsText as s } from '../settings/strings.svelte'
  import type { GivenFile, QuickBarBridge } from './bridge'
  import { quickBarEntries, type Action, type Entry, type RecentFile } from './entries'

  let {
    bridge,
    engine = loadConvertEngine,
    recentFiles = async () => (await platform.files.recent()) as RecentFile[],
    onShown = async () => {},
  }: {
    bridge: QuickBarBridge
    /** the Batch convert runner, loaded on the first conversion (tests pass a fake) */
    engine?: () => Promise<ConvertEngine>
    recentFiles?: () => Promise<RecentFile[]>
    onShown?: () => Promise<void>
  } = $props()

  /** a file on the bar: the main process's (by index) or one with no path, held here */
  interface Item extends Omit<GivenFile, 'index'> {
    index?: number
    file?: File
  }
  interface Result {
    id: number
    name: string
  }

  let items = $state.raw<Item[]>([])
  let recent = $state.raw<RecentFile[]>([])
  let query = $state('')
  let active = $state(0)
  let progress = $state<{ current: number; total: number }>()
  let results = $state.raw<Result[]>([])
  let skipped = $state.raw<{ name: string; reason: string }[]>([])
  let notes = $state.raw<string[]>([])
  let message = $state('')
  let field = $state<HTMLInputElement>()
  let resultList = $state<HTMLElement>()
  let controller: AbortController | undefined

  /** each item's conversions, a .glad's by the kind it exports as (Batch convert's way) */
  let listed = $state.raw<Listed[]>([])
  /** files given while a conversion runs, shown once it is done */
  let waiting: Item[] | undefined
  const listing = $derived(
    !progress && !results.length && !skipped.length && !notes.length && !message,
  )
  const entries = $derived(
    listing
      ? quickBarEntries({
          files: listed,
          recent,
          query,
          lang: currentLang(),
          text: s,
          label: (ext, files) => targetName(ext, files, saveFormatLabel),
          // a file with no path has nothing to open
        }).filter(
          (entry) =>
            entry.action.do !== 'open-given' || items.some((item) => item.index !== undefined),
        )
      : [],
  )
  const activeEntry = $derived(entries[Math.min(active, entries.length - 1)])

  async function show(next: Item[]): Promise<void> {
    if (progress) return void (waiting = next)
    items = next
    // the previous files' conversions must not run against these while their plans are read
    listed = []
    const plans = await Promise.all(
      next.map(async (item) =>
        listFile(
          new File([], item.name),
          /\.glad$/i.test(item.name)
            ? await bytesOf(item)
                .then((bytes) => gladExportKind(bytes))
                .catch(() => undefined)
            : undefined,
        ),
      ),
    )
    if (items === next) listed = plans
  }

  // the store hands each file with its bytes: only the names stay in the bar
  const lighter = (files: RecentFile[]): RecentFile[] => files.map(({ id, name }) => ({ id, name }))

  function reset(): void {
    query = ''
    active = 0
    results = []
    skipped = []
    notes = []
    message = ''
  }

  $effect(() => {
    void bridge.call('files').then((files) => show(files as GivenFile[]))
    void recentFiles().then((files) => (recent = lighter(files)))
    const offFiles = bridge.on('quickbar-files', (files) => {
      if (!progress) reset()
      void show(files as GivenFile[])
    })
    const offShown = bridge.on('quickbar-shown', () => {
      void onShown()
      void recentFiles().then((files) => (recent = lighter(files)))
      field?.focus()
    })
    // the shortcut, pressed while the bar has the focus: closing the bar may quit the app, and
    // a running conversion would be lost with it
    const offToggle = bridge.on('quickbar-toggle', () => {
      if (!progress) void bridge.call('hide')
    })
    field?.focus()
    return () => {
      offFiles()
      offShown()
      offToggle()
    }
  })

  async function close(): Promise<void> {
    if (progress) return void controller?.abort()
    reset()
    items = []
    listed = []
    await bridge.call('clear')
    await bridge.call('hide')
  }

  async function run(action: Action): Promise<void> {
    switch (action.do) {
      case 'convert':
        return convert(action.ext)
      case 'pair': {
        await show((await bridge.call('pick', { extensions: action.from })) as GivenFile[])
        if (items.length) await convert(action.to)
        return
      }
      case 'choose':
        await show((await bridge.call('pick', { extensions: null })) as GivenFile[])
        query = ''
        return
      case 'open-given':
        for (const item of items)
          if (item.index !== undefined) await bridge.call('open_source', { index: item.index })
        return
      case 'recent':
        return void (await bridge.call('open_recent', { id: action.id }))
      case 'open-file':
        return void (await bridge.call('open_file'))
      case 'open-app':
        return void (await bridge.call('open_app'))
    }
  }

  const bytesOf = async (item: Item): Promise<Uint8Array<ArrayBuffer>> =>
    item.file
      ? new Uint8Array(await item.file.arrayBuffer())
      : ((await bridge.call('read', { index: item.index })) as Uint8Array<ArrayBuffer>)

  // the main process answers a refused call with its message as a string
  const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

  /** one file after another, each written as soon as it is converted */
  async function convert(ext: string): Promise<void> {
    controller = new AbortController()
    const { signal } = controller
    const files = items
    const plans = listed
    const written: Result[] = []
    const left: { name: string; reason: string }[] = []
    const said = new Set<string>()
    progress = { current: 0, total: files.length }
    try {
      const runner = await engine()
      for (const [at, item] of files.entries()) {
        if (signal.aborted) break
        progress = { current: at + 1, total: files.length }
        const choice = choiceFor(plans[at]!, ext)
        if (!choice) {
          left.push({
            name: item.name,
            reason: t('convertCannotTo', { format: targetName(ext, [], saveFormatLabel) }),
          })
          continue
        }
        // a file that cannot be read or written is listed with its reason; the others go on
        try {
          const file = new File([await bytesOf(item)], item.name)
          const done = await runner.convertFiles([{ file, choice }], { signal })
          if (done.canceled) break
          left.push(...done.skipped)
          for (const note of done.notes) said.add(note.text)
          for (const out of done.files)
            written.push(
              (await bridge.call(
                'write',
                { index: item.index ?? null, name: out.name },
                out.bytes,
              )) as Result,
            )
        } catch (error) {
          left.push({ name: item.name, reason: reasonOf(error) })
        }
      }
      message = signal.aborted ? s('quickbarCanceled') : ''
    } catch (error) {
      message = s('quickbarFailed', { error: reasonOf(error) })
    } finally {
      progress = undefined
      controller = undefined
    }
    if (waiting) void show(waiting)
    waiting = undefined
    results = written
    skipped = left
    notes = [...said]
    if (!message && !written.length && !left.length) message = s('quickbarCanceled')
    await tick()
    resultList?.querySelector<HTMLButtonElement>('button')?.focus()
  }

  function keydown(event: KeyboardEvent): void {
    if (isComposing(event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      void close()
      return
    }
    if (event.target !== field || !entries.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      active = (Math.min(active, entries.length - 1) + step + entries.length) % entries.length
    } else if (event.key === 'Enter' && activeEntry) {
      event.preventDefault()
      void run(activeEntry.action)
    }
  }

  /** dropped or pasted files: by path through the main process, else held here (Downloads) */
  function take(files: File[]): void {
    if (!files.length || progress) return
    const withPath = bridge.add(files)
    if (withPath.some(Boolean)) return
    reset()
    void bridge.call('clear')
    void show(files.map((file) => ({ name: file.name, size: file.size, file })))
  }

  const optionId = (entry: Entry) => `quickbar-option-${entry.id.replace(/[^\w-]/g, '_')}`
</script>

<svelte:window onkeydown={keydown} />

<div
  class="quickbar"
  role="presentation"
  ondragover={(event) => event.preventDefault()}
  ondrop={(event) => {
    event.preventDefault()
    take([...(event.dataTransfer?.files ?? [])])
  }}
  onpaste={(event) => {
    const files = [...(event.clipboardData?.files ?? [])]
    if (files.length) {
      event.preventDefault()
      take(files)
    }
  }}
>
  <input
    bind:this={field}
    bind:value={query}
    class="quickbar-field"
    type="text"
    role="combobox"
    aria-label={s('quickbarField')}
    aria-expanded={entries.length > 0}
    aria-controls="quickbar-options"
    aria-autocomplete="list"
    aria-activedescendant={activeEntry ? optionId(activeEntry) : undefined}
    placeholder={s('quickbarPlaceholder')}
    autocomplete="off"
    spellcheck="false"
    disabled={!!progress}
    oninput={() => {
      // typing again leaves the results for the list
      const typed = query
      reset()
      query = typed
    }}
  />
  {#if items.length}
    <p class="quickbar-files" data-quickbar-files>
      {items.length === 1 ? items[0]!.name : s('quickbarFiles', { n: items.length })}
    </p>
  {/if}
  <div class="quickbar-live" aria-live="polite">
    {#if progress}
      <div class="quickbar-progress">
        <span>{s('quickbarConverting', progress)}</span>
        <button type="button" class="quickbar-button" onclick={() => controller?.abort()}
          >{s('quickbarCancel')}</button
        >
      </div>
    {:else if message}
      <p class="quickbar-message">{message}</p>
    {:else if results.length || skipped.length}
      <p class="quickbar-message">{s('quickbarDone', { n: results.length })}</p>
    {/if}
  </div>
  {#if results.length || skipped.length || notes.length}
    <ul class="quickbar-results" bind:this={resultList} data-quickbar-results>
      {#each results as result (result.id)}
        <li>
          <span class="quickbar-name">{result.name}</span>
          <button
            type="button"
            class="quickbar-button"
            onclick={() => void bridge.call('open_result', { id: result.id })}
            >{s('quickbarOpen')}</button
          >
          <button
            type="button"
            class="quickbar-button"
            onclick={() => void bridge.call('reveal_result', { id: result.id })}
            >{s('quickbarShowInFolder')}</button
          >
        </li>
      {/each}
      {#each skipped as file, index (index)}
        <li class="quickbar-skipped">{s('quickbarNotConverted', file)}</li>
      {/each}
      {#each notes as note (note)}
        <li class="quickbar-note">{note}</li>
      {/each}
    </ul>
  {/if}
  {#if listing}
    <ul
      id="quickbar-options"
      class="quickbar-options"
      role="listbox"
      aria-label={s('quickbarField')}
    >
      {#each entries as entry, index (entry.id)}
        <!-- the combobox's arrows and Enter are the options' keyboard (aria-activedescendant) -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={optionId(entry)}
          role="option"
          class="quickbar-option"
          aria-selected={entry === activeEntry}
          data-quickbar-entry={entry.id}
          onpointermove={() => (active = index)}
          onclick={() => void run(entry.action)}
        >
          <span class="quickbar-name">{entry.label}</span>
          {#if entry.detail}<span class="quickbar-detail">{entry.detail}</span>{/if}
        </li>
      {:else}
        <li class="quickbar-empty" role="presentation">{s('quickbarNothing')}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  :global(html, body) {
    margin: 0;
    height: 100%;
    overflow: hidden;
    background: transparent;
  }
  .quickbar {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 6px;
    height: 100vh;
    padding: 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-12);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: 14px;
  }
  .quickbar-field {
    box-sizing: border-box;
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8);
    background: var(--bg-content);
    color: var(--text);
    font: inherit;
    font-size: 16px;
  }
  .quickbar-field:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .quickbar-files,
  .quickbar-message {
    margin: 0;
    padding: 0 4px;
    color: var(--text-secondary);
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .quickbar-progress {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 4px;
  }
  .quickbar-options,
  .quickbar-results {
    flex: 1;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .quickbar-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 10px;
    border-radius: var(--radius-6);
    cursor: pointer;
  }
  .quickbar-option[aria-selected='true'] {
    background: var(--bg-selected);
  }
  .quickbar-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .quickbar-detail,
  .quickbar-empty,
  .quickbar-note,
  .quickbar-skipped {
    color: var(--text-muted);
    font-size: 12px;
  }
  .quickbar-empty,
  .quickbar-note,
  .quickbar-skipped {
    padding: 8px 10px;
  }
  .quickbar-results li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px;
  }
  .quickbar-button {
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6);
    background: var(--surface-subtle);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .quickbar-button:hover {
    background: var(--bg-hover);
  }
</style>
