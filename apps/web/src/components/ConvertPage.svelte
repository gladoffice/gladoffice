<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The Batch convert page (docs/spec/conversions.md, 10.2; shell.md, Batch convert page):
  // loaded the first time it opens, shown in Home's place. Files of any kind, one target for
  // all or one per category, converted one at a time by the runner (./convert/), loaded with
  // the page; the result goes to the shell's export.
  import { untrack } from 'svelte'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { OfficeFile } from '@gladoffice/platform'
  import { allTargetExtensions } from '@gladoffice/platform/conversions'
  import type { ConversionCategory } from '@gladoffice/platform/conversions'
  import type { RecipeStep } from '@gladoffice/platform/recipes'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import {
    EXPORT_OPTIONS,
    exportDefaults,
    exportSettingsFor,
    type ExportOptionGroup,
    type ExportSettings,
  } from '@gladoffice/platform/export-settings'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ArrowLeft } from 'lucide'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { gladExportKind } from '../glad-export-kind'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { takeFiles } from '../lib/handed-files'
  import { openHomePage } from '../lib/ui.svelte'
  import { exportFromEditor } from '../lib/workspace.svelte'
  import { parseConvertQuery } from '../convert-route'
  import { saveFormatLabel } from '../save-format-label'
  import {
    acceptOf,
    categoriesOf,
    categoryTargets,
    choiceFor,
    chosenExtension,
    firstTarget,
    jobsOf,
    listFile,
    optionsOf,
    PDF_PICTURE_START,
    startMode,
    startTarget,
    targetName,
    targetsOf,
    type Listed,
    type Mode,
  } from '../convert-plan'
  import {
    loadConvertEngine,
    type ConvertEngine,
    type ConvertJob,
    type ConvertSettings,
  } from '../convert-engine'

  let {
    query = '',
    engine = loadConvertEngine,
    exportFile = exportFromEditor,
  }: {
    /** the route's query (`to=pdf&from=docx`, conversions.md 10.4) */
    query?: string
    /** the runner, loaded on the first Convert (tests pass a fake) */
    engine?: () => Promise<ConvertEngine>
    /** the shell's export: it picks the destination */
    exportFile?: (file: OfficeFile) => Promise<boolean>
  } = $props()

  // the route: an unknown `to` or `from` is ignored
  const route = $derived(parseConvertQuery(query))
  const routeTarget = $derived(
    route.to && allTargetExtensions().includes(route.to) ? route.to : undefined,
  )
  const accept = $derived(acceptOf(route.from))

  let files = $state.raw<Listed[]>([])
  // Use a recipe (10.9): its part and the steps' code load when it is chosen or a link has one
  const recipeLink = $derived(new URLSearchParams(query).get('recipe') ?? undefined)
  const recipePart = lazyPart(async () => {
    ;({ recipeFit } = await import('../convert/recipe'))
    return import('../convert/RecipePart.svelte')
  })
  let recipeFit = $state.raw<typeof import('../convert/recipe').recipeFit>()
  let recipe = $state.raw<readonly RecipeStep[]>()
  $effect(() => {
    if (recipeLink) chosenMode = 'recipe'
  })

  let chosenMode = $state<Mode | 'recipe'>()
  const mode = $derived(chosenMode ?? startMode(files, routeTarget))
  /** the formats' mode, which a recipe has none of */
  const formatMode = $derived(mode === 'per-type' ? mode : 'all')

  // One format for all: every target a listed file reaches (the route's first when it names one)
  const allMenu = $derived.by(() => {
    const reached = targetsOf(files)
    return routeTarget && !reached.includes(routeTarget) ? [routeTarget, ...reached] : reached
  })
  let allChoice = $state<string>()
  const allTarget = $derived(
    allChoice && allMenu.includes(allChoice)
      ? allChoice
      : (routeTarget ?? firstTarget(files, allMenu)),
  )

  // A format per type: one menu per category present, its own targets only
  const categories = $derived(categoriesOf(files))
  let typeChoices = $state<Partial<Record<ConversionCategory, string>>>({})
  const typeMenus = $derived(
    categories.map((category) => {
      const own = files.filter((listed) => listed.category === category)
      const menu = categoryTargets(files, category)
      const chosen = typeChoices[category]
      return {
        category,
        menu,
        target: chosen && menu.includes(chosen) ? chosen : startTarget(own, menu),
      }
    }),
  )
  const typeTargets = $derived(
    Object.fromEntries(typeMenus.map(({ category, target }) => [category, target])) as Partial<
      Record<ConversionCategory, string>
    >,
  )

  const formatJobs = $derived(jobsOf(files, formatMode, allTarget, typeTargets))
  const jobs = $derived(mode === 'recipe' ? recipeJobs() : formatJobs)
  const options = $derived(optionsOf(mode === 'recipe' ? [] : formatJobs.map((job) => job.choice)))
  const recipeOf = (listed: Listed) =>
    recipe && listed.category ? recipeFit?.(recipe, listed.file.name) : undefined
  function recipeJobs(): ConvertJob[] {
    return files.flatMap((listed) => {
      const made = recipeOf(listed)
      if (!recipe || !made || 'reason' in made) return []
      const choice = made.convertTo ? choiceFor(listed, made.convertTo) : undefined
      return [{ file: listed.file, recipe, ...(choice && { choice }) }]
    })
  }

  // the options, with the editors' own start values from the table (conversions.md, 10.1)
  let quality = $state<number>()
  let resizeMode = $state<'none' | 'percent' | 'fit'>('none')
  let percent = $state(50)
  let fitWidth = $state(1920)
  let fitHeight = $state(1080)
  let pageSize = $state<'fit' | 'a4' | 'letter'>(PDF_PICTURE_START.pageSize)
  let margin = $state<number>(PDF_PICTURE_START.margin)
  let bitrate = $state<number>()
  const bitrates = $derived(options.bitrate)
  // a new target starts from its own values, as its Save As does
  const qualityTarget = $derived(options.quality?.ext)
  const bitrateTarget = $derived(options.bitrate?.ext)
  $effect(() => {
    if (qualityTarget) quality = untrack(() => options.quality?.start)
  })
  $effect(() => {
    if (bitrateTarget) bitrate = untrack(() => options.bitrate?.start)
  })

  // Settings (10.7): a former dialog export's options, each group from its start values
  const groupNames: Record<ExportOptionGroup, () => string> = {
    video: () => t('convertVideo'),
    gif: () => t('convertGif'),
    images: () => t('convertPageImages'),
    epub: () => t('convertEpub'),
    pdf: () => t('convertPdf'),
  }
  const videoQualityNames = {
    medium: () => t('convertQualityMedium'),
    high: () => t('convertQualityHigh'),
    'very-high': () => t('convertQualityVeryHigh'),
  }
  let exportChoices = $state(
    Object.fromEntries(
      (Object.keys(EXPORT_OPTIONS) as ExportOptionGroup[]).map((group) => [
        group,
        exportDefaults(group),
      ]),
    ) as Record<ExportOptionGroup, ExportSettings>,
  )

  let running = $state(false)
  /** the running file's export progress in percent, when the export reports one */
  let filePercent = $state<number>()
  let progress = $state<{ current: number; total: number; name: string }>()
  let skipped = $state.raw<{ name: string; reason: string }[]>([])
  /** what the editors said about the converted files, each text once (runner.ts noteList) */
  let notes = $state.raw<{ text: string; count: number }[]>([])
  let status = $state('')
  let controller: AbortController | undefined
  let input = $state<HTMLInputElement>()

  // leaving the page cancels a run after the current file; nothing is exported then
  $effect(() => () => controller?.abort())

  /** stand-ins of the asked types: they name a target until a file is there */
  const asked = $derived(route.from.map((ext) => listFile(new File([], `file.${ext}`))))
  /** a target's name, as Save as type says it */
  const targetLabel = (ext: string, listed: readonly Listed[] = files.length ? files : asked) =>
    targetName(ext, listed, saveFormatLabel)
  /** a format menu's entries (a long list: the shared MenuSelect, shell.md › UI consistency) */
  const formatOptions = (menu: readonly string[], listed?: readonly Listed[]) =>
    menu.map((ext) => ({ value: ext, label: targetLabel(ext, listed) }))
  const categoryName = (category: ConversionCategory) =>
    category === 'images'
      ? t('convertPictures')
      : category === 'subtitles'
        ? t('convertSubtitles')
        : t(`label_${category}`)

  /** what a listed file is written as, or why it is not */
  function fileTarget(listed: Listed): string {
    if (!listed.category) return t('convertCannot')
    if (mode === 'recipe') {
      const made = recipeOf(listed)
      if (!made) return ''
      return 'reason' in made ? made.reason : targetLabel(made.convertTo ?? made.ext, [listed])
    }
    const ext = chosenExtension(listed, formatMode, allTarget, typeTargets)
    if (!ext) return ''
    return choiceFor(listed, ext)
      ? targetLabel(ext, [listed])
      : t('convertCannotTo', { format: targetLabel(ext) })
  }

  async function add(picked: readonly File[]): Promise<void> {
    const listed = await Promise.all(
      picked.map(async (file) =>
        listFile(
          file,
          /\.glad$/i.test(file.name)
            ? await gladExportKind(new Uint8Array(await file.arrayBuffer()))
            : undefined,
        ),
      ),
    )
    files = [...files, ...listed]
  }

  function added(): void {
    void add([...(input?.files ?? [])])
    if (input) input.value = ''
  }

  const isFileDrag = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
  function dragover(event: DragEvent): void {
    if (!isFileDrag(event) || running) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }
  function drop(event: DragEvent): void {
    if (!isFileDrag(event)) return
    // handled here: the shell's drop leaves these files alone
    event.preventDefault()
    if (!running) void add([...(event.dataTransfer?.files ?? [])])
  }

  const whole = (n: number | undefined, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(Number(n) || min)))

  function settings(): ConvertSettings {
    return {
      ...(options.quality && { quality: whole(quality, 1, 100) }),
      ...(options.resize && {
        resize:
          resizeMode === 'percent'
            ? { mode: 'percent', percent: whole(percent, 1, 400) }
            : resizeMode === 'fit'
              ? {
                  mode: 'fit',
                  width: whole(fitWidth, 1, 16384),
                  height: whole(fitHeight, 1, 16384),
                }
              : { mode: 'none' },
      }),
      ...(options.pdfPage && { pdf: { pageSize, margin: Math.max(0, Number(margin) || 0) } }),
      ...(options.bitrate && bitrate && { bitrate }),
      ...(options.groups.length > 0 && {
        export: Object.fromEntries(
          options.groups.map((group) => [group, exportSettingsFor(group, exportChoices[group])]),
        ),
      }),
    }
  }

  async function run(): Promise<void> {
    const todo = jobs
    // files that cannot be written in their target are skipped with that reason
    const left = files
      .filter((listed) => !todo.some((job) => job.file === listed.file))
      .map((listed) => ({ name: listed.file.name, reason: fileTarget(listed) }))
    const signal = (controller = new AbortController()).signal
    running = true
    skipped = []
    notes = []
    status = ''
    // visible at once (shell.md, Long actions), before the runner loads
    progress = { current: todo.length ? 1 : 0, total: todo.length, name: todo[0]?.file.name ?? '' }
    await nextPaint()
    try {
      const runner = await engine()
      const result = await runner.convertFiles(todo, {
        signal,
        settings: settings(),
        progress: (current, total, name) => {
          // a picture starting beside a document keeps the document's name and its percent
          if (name !== progress?.name) filePercent = undefined
          progress = { current, total, name }
        },
        fileProgress: (done, total) =>
          (filePercent = total ? Math.min(100, Math.round((done / total) * 100)) : undefined),
      })
      skipped = [...left, ...result.skipped]
      if (result.canceled || signal.aborted) {
        status = t('convertCanceled')
        return
      }
      const out = await runner.convertedOutput(result.files)
      // a Cancel while the output was prepared (the zip module loading) exports nothing either
      if (signal.aborted) {
        status = t('convertCanceled')
        return
      }
      notes = result.notes
      if (out) await exportFile(out)
    } catch (error) {
      status = t('convertFailed', { error: error instanceof Error ? error.message : String(error) })
    } finally {
      running = false
      progress = undefined
      filePercent = undefined
      controller = undefined
    }
  }

  // "Which formats are supported?" (10.8): the map loads when it first opens
  const formatsMap = lazyPart(() => import('./ConvertFormatsMap.svelte'))
  let mapOpen = $state(false)
  /** a highlighted target on the map sets the converter's target, as its menu would */
  function mapTarget(ext: string, category: ConversionCategory | undefined): void {
    if (mode === 'all') allChoice = ext
    else if (category) typeChoices = { ...typeChoices, [category]: ext }
  }

  function tools(event: MouseEvent): void {
    if (!plainClick(event)) return
    event.preventDefault()
    openHomePage('tools')
  }
  // what was dropped on the Tools page (tools.md)
  void add(takeFiles())
</script>

<div class="convert-panel" data-file-drop ondragover={dragover} ondrop={drop} role="presentation">
  <section class="convert-page gladoffice-form" aria-labelledby="convert-page-title">
    <a class="convert-back" href="#/tools" onclick={tools}
      ><Icon icon={ArrowLeft} size={16} mirrors />{t('label_tools')}</a
    >
    <h1 id="convert-page-title">{t('label_convert')}</h1>
    <details
      class="convert-map-toggle"
      ontoggle={(event) => (mapOpen ||= event.currentTarget.open)}
      data-convert-map
    >
      <summary>{t('convertMapToggle')}</summary>
      {#if mapOpen}
        {@const FormatsMap = formatsMap.need()}
        {#if FormatsMap}
          <FormatsMap {files} onTarget={mapTarget} />
        {/if}
      {/if}
    </details>
    <input
      bind:this={input}
      type="file"
      multiple
      {accept}
      hidden
      onchange={added}
      data-convert-input
    />
    <button
      type="button"
      class="convert-button"
      disabled={running}
      onclick={() => input?.click()}
      data-convert-add>{t('convertAddFiles')}</button
    >
    {#if files.length}
      <ul class="convert-files" aria-label={t('convertFiles')} data-convert-files>
        {#each files as listed, index (listed)}
          <li class:cannot={!listed.category}>
            <span class="convert-name"><bdi>{listed.file.name}</bdi></span>
            <span class="convert-kind">{listed.category ? categoryName(listed.category) : ''}</span>
            <span class="convert-target">{fileTarget(listed)}</span>
            <button
              type="button"
              class="convert-remove icon-button"
              disabled={running}
              aria-label={t('convertRemove', { name: listed.file.name })}
              title={t('convertRemove', { name: listed.file.name })}
              onclick={() => (files = files.filter((_, other) => other !== index))}
              >{@html trustedHtml(icon('close'))}</button
            >
          </li>
        {/each}
      </ul>
    {/if}

    <fieldset class="convert-to" disabled={running}>
      <legend>{t('convertTo')}</legend>
      <label
        ><input
          type="radio"
          name="convert-mode"
          value="all"
          checked={mode === 'all'}
          onchange={() => (chosenMode = 'all')}
          data-convert-mode="all"
        />{t('convertOneForAll')}</label
      >
      <label
        ><input
          type="radio"
          name="convert-mode"
          value="per-type"
          checked={mode === 'per-type'}
          onchange={() => (chosenMode = 'per-type')}
          data-convert-mode="per-type"
        />{t('convertPerType')}</label
      >
      <label
        ><input
          type="radio"
          name="convert-mode"
          value="recipe"
          checked={mode === 'recipe'}
          onchange={() => (chosenMode = 'recipe')}
          data-convert-mode="recipe"
        />{t('convertUseRecipe')}</label
      >
      {#if mode === 'recipe'}
        {@const RecipePart = recipePart.need()}
        {#if RecipePart}
          <RecipePart
            link={recipeLink}
            disabled={running}
            onchange={(steps) => (recipe = steps)}
            {exportFile}
          />
        {/if}
      {:else if mode === 'all'}
        {#if allMenu.length}
          <div class="convert-field">
            <span aria-hidden="true">{t('convertTo')}</span>
            <span class="convert-menu" data-convert-all-target data-value={allTarget}>
              <MenuSelect
                label={t('convertTo')}
                value={allTarget}
                options={() => formatOptions(allMenu)}
                onPick={(ext) => (allChoice = ext)}>{targetLabel(allTarget)}</MenuSelect
              >
            </span>
          </div>
        {/if}
      {:else}
        {#each typeMenus as { category, menu, target } (category)}
          {@const own = files.filter((listed) => listed.category === category)}
          <div class="convert-field">
            <span aria-hidden="true">{categoryName(category)}</span>
            <span class="convert-menu" data-convert-target={category} data-value={target}>
              <MenuSelect
                label={categoryName(category)}
                value={target}
                options={() => formatOptions(menu, own)}
                onPick={(ext) => (typeChoices = { ...typeChoices, [category]: ext })}
                >{targetLabel(target, own)}</MenuSelect
              >
            </span>
          </div>
        {/each}
      {/if}
    </fieldset>

    {#if options.quality || options.resize || options.pdfPage || bitrates}
      <fieldset class="convert-options" disabled={running}>
        {#if options.quality}
          <label class="convert-field"
            ><span>{t('convertQuality')}</span>
            <input type="range" min="1" max="100" bind:value={quality} data-convert-quality /><span
              class="convert-number">{quality}</span
            ></label
          >
        {/if}
        {#if options.resize}
          <div class="convert-field">
            <span id="convert-resize-label">{t('convertResize')}</span>
            <Select
              bind:value={resizeMode}
              labelledby="convert-resize-label"
              options={[
                { value: 'none', label: t('convertResizeNone') },
                { value: 'percent', label: t('convertResizePercent') },
                { value: 'fit', label: t('convertResizeFit') },
              ]}
              data-convert-resize=""
            />
          </div>
          {#if resizeMode === 'percent'}
            <label class="convert-field convert-sub"
              ><input
                type="number"
                min="1"
                max="400"
                aria-label={t('convertResizePercent')}
                bind:value={percent}
                data-convert-percent
              /> %</label
            >
          {:else if resizeMode === 'fit'}
            <div class="convert-field convert-sub">
              <input
                type="number"
                min="1"
                aria-label={t('convertWidth')}
                bind:value={fitWidth}
                data-convert-width
              />
              ×
              <input
                type="number"
                min="1"
                aria-label={t('convertHeight')}
                bind:value={fitHeight}
                data-convert-height
              /> px
            </div>
          {/if}
        {/if}
        {#if options.pdfPage}
          <div class="convert-field">
            <span id="convert-page-size-label">{t('convertPageSize')}</span>
            <Select
              bind:value={pageSize}
              labelledby="convert-page-size-label"
              options={[
                { value: 'fit', label: t('convertPageFit') },
                { value: 'a4', label: t('convertPageA4') },
                { value: 'letter', label: t('convertPageLetter') },
              ]}
              data-convert-page-size=""
            />
          </div>
          {#if pageSize !== 'fit'}
            <label class="convert-field"
              ><span>{t('convertMargin')}</span>
              <input
                type="number"
                min="0"
                max="100"
                bind:value={margin}
                data-convert-margin
              /></label
            >
          {/if}
        {/if}
        {#if bitrates}
          <div class="convert-field">
            <span id="convert-bitrate-label">{t('convertBitrate')}</span>
            <Select
              bind:value={bitrate}
              labelledby="convert-bitrate-label"
              options={bitrates.choices.map((choice) => ({
                value: choice,
                label: t('convertKbps', { n: choice }),
              }))}
              data-convert-bitrate=""
            />
          </div>
        {/if}
      </fieldset>
    {/if}

    {#if options.groups.length}
      <details class="convert-settings" data-convert-settings>
        <summary>{t('convertSettings')}</summary>
        <fieldset disabled={running}>
          {#each options.groups as group (group)}
            <fieldset class="convert-group" data-convert-group={group}>
              <legend>{groupNames[group]()}</legend>
              {#if group === 'video'}
                <div class="convert-field">
                  <span id="convert-video-resolution-label">{t('convertResolution')}</span>
                  <Select
                    bind:value={exportChoices.video.resolution}
                    labelledby="convert-video-resolution-label"
                    options={EXPORT_OPTIONS.video.resolution.choices.map((choice) => ({
                      value: choice as number,
                      label: `${choice}p`,
                    }))}
                    data-convert-setting="video.resolution"
                  />
                </div>
                <div class="convert-field">
                  <span id="convert-video-fps-label">{t('convertFrameRate')}</span>
                  <Select
                    bind:value={exportChoices.video.fps}
                    labelledby="convert-video-fps-label"
                    options={EXPORT_OPTIONS.video.fps.choices.map((choice) => ({
                      value: choice as number,
                      label: t('convertFps', { n: choice }),
                    }))}
                    data-convert-setting="video.fps"
                  />
                </div>
                <div class="convert-field">
                  <span id="convert-video-quality-label">{t('convertQuality')}</span>
                  <Select
                    bind:value={exportChoices.video.videoQuality}
                    labelledby="convert-video-quality-label"
                    options={EXPORT_OPTIONS.video.videoQuality.choices.map((choice) => ({
                      value: choice,
                      label: videoQualityNames[choice](),
                    }))}
                    data-convert-setting="video.videoQuality"
                  />
                </div>
              {:else if group === 'gif'}
                <div class="convert-field">
                  <span id="convert-gif-width-label">{t('convertWidth')}</span>
                  <Select
                    bind:value={exportChoices.gif.width}
                    labelledby="convert-gif-width-label"
                    options={EXPORT_OPTIONS.gif.width.choices.map((choice) => ({
                      value: choice as number,
                      label: t('convertPixels', { n: choice }),
                    }))}
                    data-convert-setting="gif.width"
                  />
                </div>
                <div class="convert-field">
                  <span id="convert-gif-fps-label">{t('convertFrameRate')}</span>
                  <Select
                    bind:value={exportChoices.gif.fps}
                    labelledby="convert-gif-fps-label"
                    options={EXPORT_OPTIONS.gif.fps.choices.map((choice) => ({
                      value: choice as number,
                      label: t('convertFps', { n: choice }),
                    }))}
                    data-convert-setting="gif.fps"
                  />
                </div>
              {:else if group === 'images'}
                <label class="convert-field"
                  ><span>{t('convertQuality')}</span>
                  <input
                    type="number"
                    min={EXPORT_OPTIONS.images.quality.min}
                    max={EXPORT_OPTIONS.images.quality.max}
                    bind:value={exportChoices.images.quality}
                    data-convert-setting="images.quality"
                  /></label
                >
                <div class="convert-field">
                  <span id="convert-images-scale-label">{t('convertScale')}</span>
                  <Select
                    bind:value={exportChoices.images.scale}
                    labelledby="convert-images-scale-label"
                    options={EXPORT_OPTIONS.images.scale.choices.map((choice) => ({
                      value: choice as number,
                      label: `${choice}×`,
                    }))}
                    data-convert-setting="images.scale"
                  />
                </div>
              {:else if group === 'pdf'}
                <label
                  ><input
                    type="checkbox"
                    bind:checked={exportChoices.pdf.bookmarks}
                    data-convert-setting="pdf.bookmarks"
                  />{t('convertBookmarks')}</label
                >
              {:else}
                <label
                  ><input
                    type="checkbox"
                    bind:checked={exportChoices.epub.toc}
                    data-convert-setting="epub.toc"
                  />{t('convertToc')}</label
                >
              {/if}
            </fieldset>
          {/each}
        </fieldset>
      </details>
    {/if}

    {#if progress}
      <p class="convert-status" aria-live="polite" data-convert-progress>
        {t('convertProgress', progress)}
      </p>
      {#if filePercent !== undefined}
        <p class="convert-status" data-convert-file-progress>
          {t('convertFilePercent', { percent: filePercent })}
        </p>
      {/if}
    {/if}
    {#if status}
      <p class="convert-status" role="status">{status}</p>
    {/if}
    {#if skipped.length}
      <div class="convert-skipped" data-convert-skipped>
        <h2>{t('convertSkipped')}</h2>
        <ul class="convert-files">
          {#each skipped as entry, index (index)}
            <li>
              <span class="convert-name"><bdi>{entry.name}</bdi></span>
              <span class="convert-reason">{entry.reason}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if notes.length}
      <div class="convert-skipped" data-convert-notes>
        <h2>{t('convertNotes')}</h2>
        <ul class="convert-files">
          {#each notes as note (note.text)}
            <li>
              <span class="convert-note">{note.text}</span>
              {#if note.count > 1}<span class="convert-count">×{note.count}</span>{/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <div class="convert-buttons">
      {#if running}
        <button
          type="button"
          class="convert-button"
          onclick={() => controller?.abort()}
          data-convert-cancel>{t('cancel')}</button
        >
      {/if}
      <button
        type="button"
        class="primary-button"
        disabled={running || !jobs.length}
        onclick={() => void run()}
        data-convert-run>{t('convertRun')}</button
      >
    </div>
  </section>
</div>

<style>
  /* the Other viewers/editors page's look (ViewersPage.svelte) and the picture batch dialog's fields */
  .convert-panel {
    /* Batch convert's solid kind colour, the logo blue (shell.md, Kind colours and UI consistency) */
    --accent: var(--kind-convert-accent);
    --accent-dark: var(--kind-convert-accent-hover);
    height: 100%;
    overflow: auto;
  }
  .convert-page {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding: 24px 16px 32px;
    color: var(--text);
    font-size: 14px;
  }
  /* as the way back of every tool (tools/tools.css) */
  .convert-back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-secondary);
    font-size: 14px;
    text-decoration: none;
  }
  .convert-back:hover {
    color: var(--text);
    text-decoration: underline;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 22px;
    font-weight: 600;
  }
  h2 {
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 600;
  }
  /* global within the panel: the recipe part (convert/RecipePart.svelte) wears them too */
  .convert-panel :global(.convert-button) {
    padding: 8px 14px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .convert-panel :global(.convert-button:hover:not(:disabled)) {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  .convert-panel :global(.convert-files) {
    align-self: stretch;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface);
  }
  .convert-panel :global(.convert-files li) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 10px;
    row-gap: 2px;
    min-height: 36px;
    padding: 4px 4px 4px 12px;
  }
  .convert-panel :global(.convert-files li + li) {
    border-top: 1px solid var(--border);
  }
  .convert-name {
    flex: 1 1 160px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .convert-kind,
  .convert-target,
  .convert-reason,
  .convert-count {
    color: var(--text-secondary);
    font-size: 12px;
  }
  .convert-reason {
    flex-basis: 100%;
  }
  /* a note is a sentence: it wraps instead of being cut */
  .convert-note {
    flex: 1 1 160px;
    min-width: 0;
    padding-block: 4px;
    /* an editor's notes arrive one per line (the video export notice) */
    white-space: pre-line;
  }
  .convert-count {
    padding-inline-end: 8px;
    font-variant-numeric: tabular-nums;
  }
  .cannot .convert-target {
    color: var(--text-secondary);
    font-style: italic;
  }
  .convert-remove {
    cursor: pointer;
  }
  fieldset {
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-self: stretch;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    margin-bottom: 6px;
    padding: 0;
    font-weight: 600;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .convert-panel :global(.convert-field) {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    max-width: 100%;
  }
  .convert-panel :global(.convert-field > span:first-child) {
    min-width: 96px;
  }
  /* the controls' look: @gladoffice/ui form-controls.css and menu-select.css */
  .convert-menu {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
  }
  input[type='number'] {
    width: 5em;
  }
  input[type='radio'],
  input[type='range'],
  input[type='checkbox'] {
    cursor: pointer;
  }
  .convert-settings,
  .convert-map-toggle {
    align-self: stretch;
  }
  .convert-map-toggle summary {
    color: var(--text-secondary);
    cursor: pointer;
  }
  .convert-map-toggle summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .convert-settings summary {
    font-weight: 600;
    cursor: pointer;
  }
  .convert-settings > fieldset {
    gap: 12px;
    margin-top: 8px;
  }
  .convert-group legend {
    font-weight: 500;
  }
  .convert-sub {
    padding-inline-start: 104px;
  }
  .convert-number {
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  }
  .convert-status {
    margin: 0;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .convert-skipped {
    align-self: stretch;
  }
  .convert-buttons {
    display: flex;
    gap: 8px;
    align-self: flex-end;
  }
  @media (max-width: 480px) {
    .convert-sub {
      padding-inline-start: 0;
    }
  }
</style>
