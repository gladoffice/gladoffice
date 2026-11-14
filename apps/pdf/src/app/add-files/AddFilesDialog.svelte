<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import {
    File as FileIcon,
    FileCode,
    FileImage,
    FilePlus,
    FileSpreadsheet,
    FileText,
    FileType,
    GripVertical,
    Presentation,
    Upload,
    X,
    type IconNode,
  } from 'lucide';
  import { t, watch } from '@/web-svelte/reactive';
  import Icon from '@/web-svelte/Icon.svelte';
  import { getPlatform, type OpenedFile } from '@/platform';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { readDocument } from '@/app/document/runDocumentOp';
  import Button from '@/app/components/dialogs/Button.svelte';
  import Modal from '@/app/components/dialogs/Modal.svelte';
  import NumberInput from '@/app/components/dialogs/NumberInput.svelte';
  import { field, input } from '@/app/components/dialogs/form';
  import { addFilesActions } from './actions';
  import { pictureUrl, previewPdf } from './preview';
  import {
    addBlank,
    addFiles,
    ALL_EXTENSIONS,
    canSubmit,
    clampCount,
    DEFAULT_OPTIONS,
    hasRange,
    kindsIn,
    moveEntry,
    rangeError,
    removeEntry,
    SOURCE_EXTENSIONS,
    SOURCE_KINDS,
    totalPages,
    updateEntry,
    type AddFilesOptions,
    type BlankEntry,
    type Entry,
    type FileEntry,
    type InsertPosition,
    type SourceKind,
  } from './model';

  let {
    onClose,
    payload,
  }: {
    onClose: () => void;
    payload?: { mode?: 'create' | 'insert'; position?: InsertPosition; files?: OpenedFile[] };
  } = $props();

  const KIND_ICONS: Record<SourceKind, IconNode> = {
    pdf: FileText,
    image: FileImage,
    word: FileType,
    excel: FileSpreadsheet,
    powerpoint: Presentation,
    html: FileCode,
    markdown: FileCode,
  };
  const ROW_MIME = 'application/x-gladoffice-add-files-row';

  const docState = watch(documentStore);
  // the request is read once, when the dialog opens
  const request = untrack(() => payload ?? {});
  const mode = request.mode ?? 'insert';
  const hasDoc = $derived(docState.current.doc !== null);
  const pageCount = $derived(docState.current.pages.length);
  let entries = $state.raw<Entry[]>([]);
  let options = $state<AddFilesOptions>({ ...DEFAULT_OPTIONS });
  let skipped = $state<string[]>([]);
  let thumbs = $state<Record<string, string>>({});
  let dragOver = $state(false);
  let dropRow = $state<number | null>(null);
  let working = $state(false);
  const start = request.position ?? {
    at: 'after' as const,
    page: viewStore.getState().currentPage + 1,
  };
  let where = $state<InsertPosition['at']>(start.at);
  let page = $state('page' in start ? start.page : viewStore.getState().currentPage + 1);
  const position = $derived<InsertPosition>(
    where === 'start' || where === 'end' ? { at: where } : { at: where, page },
  );
  const kinds = $derived(kindsIn(entries));
  const total = $derived(totalPages(entries));
  const ready = $derived(canSubmit(entries) && !working && (mode === 'create' || hasDoc));
  const urls: string[] = [];
  $effect(() => () => {
    for (const url of urls) URL.revokeObjectURL(url);
  });

  /** Read what a new entry needs: a PDF's pages and lock, a picture's preview. */
  async function inspect(entry: FileEntry) {
    if (entry.kind === 'image') {
      const url = pictureUrl(entry.bytes);
      if (url) {
        urls.push(url);
        thumbs = { ...thumbs, [entry.id]: url };
      }
      return;
    }
    if (entry.kind !== 'pdf') return;
    try {
      const preview = await previewPdf(entry.bytes, entry.password);
      entries = updateEntry<FileEntry>(entries, entry.id, {
        pageCount: preview.pageCount,
        locked: preview.locked,
      });
      if (preview.thumbnail) thumbs = { ...thumbs, [entry.id]: preview.thumbnail };
    } catch {
      // an unreadable file says so when the pages are made, naming it
    }
  }

  function add(files: readonly OpenedFile[]) {
    const before = new Set(entries.map((entry) => entry.id));
    const result = addFiles(entries, files);
    entries = result.entries;
    skipped = result.skipped;
    for (const entry of entries)
      if (!before.has(entry.id) && entry.type === 'file') void inspect(entry);
  }

  async function addCurrent() {
    const bytes = await readDocument('addFiles', (doc) => doc.saveWithoutSecurity());
    if (!bytes) return;
    const name = docState.current.file?.name ?? t('addFiles.thisDocument');
    const result = addFiles([], [{ name: name.endsWith('.pdf') ? name : `${name}.pdf`, bytes }]);
    const entry = { ...(result.entries[0] as FileEntry), current: true };
    entries = [entry, ...entries];
    void inspect(entry);
  }

  // Create starts from the open document; files dropped on the way in come after it.
  if (mode === 'create' && documentStore.getState().doc) void addCurrent();
  if (request.files?.length) add(request.files);

  const choose = async () => {
    const files = await getPlatform().openFiles({
      multiple: true,
      filters: [{ name: t('addFiles.titleCreate'), extensions: [...ALL_EXTENSIONS] }],
    });
    if (files.length) add(files);
  };

  const readDropped = async (list: FileList | null | undefined) =>
    Promise.all(
      [...(list ?? [])].map(async (file) => ({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })),
    );

  const isFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  const isRow = (event: DragEvent) => event.dataTransfer?.types.includes(ROW_MIME) ?? false;

  const submit = async () => {
    if (!ready) return;
    working = true;
    try {
      const done =
        mode === 'create'
          ? await addFilesActions.create(entries, options)
          : await addFilesActions.insert(entries, options, position);
      if (done) onClose();
    } finally {
      working = false;
    }
  };

  const describe = (entry: FileEntry) => {
    const kind = t(`addFiles.kinds.${entry.kind}`);
    if (entry.locked) return kind;
    return entry.pageCount === null
      ? `${kind} · ${t('addFiles.pagesLater')}`
      : `${kind} · ${t('addFiles.pages', { count: entry.pageCount })}`;
  };
  const rangeMessage = (entry: Entry) => {
    const error = rangeError(entry);
    if (error === 'invalid') return t('addFiles.rangeInvalid');
    if (error === 'outside' && entry.type === 'file')
      return t('addFiles.rangeOutside', { count: entry.pageCount ?? 0 });
    return '';
  };
</script>

<Modal
  title={mode === 'create' ? t('addFiles.titleCreate') : t('addFiles.titleInsert')}
  width="lg"
  testId="add-files-dialog"
  {onClose}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    data-file-drop
    class={['file-drop', dragOver && 'drag-over']}
    ondragover={(event) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      dragOver = true;
    }}
    ondragleave={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node)) dragOver = false;
    }}
    ondrop={async (event) => {
      if (!isFiles(event)) return;
      event.preventDefault();
      dragOver = false;
      add(await readDropped(event.dataTransfer?.files));
    }}
  >
    <div class="row">
      <Button onclick={choose} testId="add-files-choose">{t('addFiles.addFiles')}</Button>
      <Button
        onclick={() => (entries = addBlank(entries, 1, mode === 'insert' && hasDoc ? 'current' : 'a4'))}
        testId="add-files-blank">{t('addFiles.addBlank')}</Button
      >
    </div>

    {#if entries.length === 0}
      <div
        class="add-files-empty"
        data-testid="add-files-empty"
      >
        <Icon icon={Upload} size={28} class="text-slate-400" />
        <div>
          <p class="text">{t('addFiles.emptyTitle')}</p>
          <p class="box-text">{t('addFiles.emptyText')}</p>
        </div>
        <ul class="list">
          {#each SOURCE_KINDS as kind (kind)}
            <li class="item">
              <Icon icon={KIND_ICONS[kind]} size={18} class="mt-0.5 shrink-0 text-slate-500" />
              <span class="item-text">
                <span class="item-text-text">
                  {t(`addFiles.kinds.${kind}`)}
                </span>
                <span class="text-2">
                  {SOURCE_EXTENSIONS[kind].join(', ')}
                </span>
              </span>
            </li>
          {/each}
          <li class="item">
            <Icon icon={FilePlus} size={18} class="mt-0.5 shrink-0 text-slate-500" />
            <span class="text-3">{t('addFiles.kinds.blank')}</span>
          </li>
        </ul>
      </div>
    {:else}
      <ol
        class="add-files-list"
        data-testid="add-files-list"
      >
        {#each entries as entry, i (entry.id)}
          <li
            class={[
              'add-files-row',
              dropRow === i && 'add-files-row-on',
              dropRow === entries.length && i === entries.length - 1 && 'add-files-list-add-files-row-on',
            ]}
            data-testid="add-files-row"
            ondragover={(event) => {
              if (!isRow(event)) return;
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              dropRow = event.clientY > rect.top + rect.height / 2 ? i + 1 : i;
            }}
            ondrop={(event) => {
              if (!isRow(event)) return;
              event.preventDefault();
              const from = Number(event.dataTransfer?.getData(ROW_MIME));
              const to = dropRow ?? i;
              dropRow = null;
              entries = moveEntry(entries, from, from < to ? to - 1 : to);
            }}
          >
            <button
              type="button"
              draggable="true"
              aria-label={t('addFiles.reorder')}
              data-tip={t('addFiles.reorder')}
              class="button"
              ondragstart={(event) => {
                event.dataTransfer?.setData(ROW_MIME, String(i));
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
              }}
              ondragend={() => (dropRow = null)}
              onkeydown={(event) => {
                if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
                event.preventDefault();
                const to = event.key === 'ArrowUp' ? i - 1 : i + 1;
                if (to < 0 || to >= entries.length) return;
                const button = event.currentTarget;
                entries = moveEntry(entries, i, to);
                // keep focus on the moved row's handle
                queueMicrotask(() =>
                  (
                    button
                      .closest('ol')
                      ?.querySelectorAll<HTMLButtonElement>('[draggable="true"]')
                      [to]
                  )?.focus(),
                );
              }}><Icon icon={GripVertical} size={16} /></button
            >
            <div
              class="add-files-row-row"
              aria-hidden="true"
            >
              {#if thumbs[entry.id]}
                <img src={thumbs[entry.id]} alt="" class="image" />
              {:else}
                <Icon
                  icon={entry.type === 'blank' ? FileIcon : KIND_ICONS[entry.kind]}
                  size={18}
                  class="text-slate-400"
                />
              {/if}
            </div>
            {#if entry.type === 'blank'}
              {@const blank = entry as BlankEntry}
              <div class="box">{t('addFiles.kinds.blank')}</div>
              <label class="label">
                <span class="label-text">{t('addFiles.blankCount')}</span>
                <NumberInput
                  min={1}
                  max={500}
                  data-testid="add-files-blank-count"
                  bind:value={
                    () => blank.count,
                    (n) => (entries = updateEntry<BlankEntry>(entries, blank.id, { count: clampCount(n) }))
                  }
                />
              </label>
              <label class="box-text">
                <span class="label-text">{t('addFiles.blankSize')}</span>
                <select
                  class={[input, 'select']}
                  value={blank.size}
                  onchange={(event) =>
                    (entries = updateEntry<BlankEntry>(entries, blank.id, {
                      size: event.currentTarget.value as BlankEntry['size'],
                    }))}
                >
                  {#if mode === 'insert' && hasDoc}
                    <option value="current">{t('addFiles.sizeCurrent')}</option>
                  {/if}
                  <option value="a4">{t('addFiles.sizeA4')}</option>
                  <option value="letter">{t('addFiles.sizeLetter')}</option>
                </select>
              </label>
            {:else}
              {@const file = entry as FileEntry}
              <div class="add-files-row-box">
                <div class="add-files-row-box-box" title={file.name}>
                  {file.current ? t('addFiles.thisDocument') : file.name}
                </div>
                <div class="box-2">{describe(file)}</div>
              </div>
              {#if file.locked}
                <label class="add-files-row-label">
                  <span class="label-text">{t('addFiles.password')}</span>
                  <input
                    type="password"
                    class={input}
                    placeholder={t('addFiles.password')}
                    aria-describedby={`${file.id}-lock`}
                    data-testid="add-files-password"
                    onchange={(event) => {
                      entries = updateEntry<FileEntry>(entries, file.id, {
                        password: event.currentTarget.value,
                      });
                      void inspect({ ...file, password: event.currentTarget.value });
                    }}
                  />
                </label>
              {:else if hasRange(file)}
                <label class="label-2">
                  <span class="label-text">{t('addFiles.range')}</span>
                  <input
                    class={[input, rangeError(file) && 'range-error']}
                    value={file.range}
                    placeholder={t('addFiles.rangePlaceholder')}
                    aria-invalid={rangeError(file) !== null}
                    aria-label={`${t('addFiles.range')}: ${file.name}`}
                    data-testid="add-files-range"
                    oninput={(event) =>
                      (entries = updateEntry<FileEntry>(entries, file.id, {
                        range: event.currentTarget.value,
                      }))}
                  />
                </label>
              {/if}
            {/if}
            <button
              type="button"
              aria-label={t('addFiles.remove', {
                name: entry.type === 'file' ? entry.name : t('addFiles.kinds.blank'),
              })}
              data-testid="add-files-remove"
              class="add-files-remove"
              onclick={() => (entries = removeEntry(entries, entry.id))}
              ><Icon icon={X} size={16} /></button
            >
            {#if entry.type === 'file' && entry.locked}
              <p id={`${entry.id}-lock`} class="add-files-row-text">
                {entry.password ? t('addFiles.passwordWrong') : t('addFiles.passwordNeeded')}
              </p>
            {:else if rangeMessage(entry)}
              <p class="alert" role="alert">
                {rangeMessage(entry)}
              </p>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}

    {#if skipped.length}
      <p class="add-files-skipped" role="status" data-testid="add-files-skipped">
        {t('addFiles.skipped', { names: skipped.join(', ') })}
      </p>
    {/if}

    {#if kinds.has('image') || kinds.has('html') || kinds.has('markdown')}
      <div class="grid-box">
        {#if kinds.has('image')}
          <fieldset class="fieldset">
            <legend class="legend">{t('addFiles.pictures')}</legend>
            <label class={[field, 'fieldset-label']}>
              <span class="fieldset-label-text">{t('addFiles.imagePage')}</span>
              <select class={input} bind:value={options.imagePage} data-testid="add-files-image-page">
                <option value="fit">{t('addFiles.imageFit')}</option>
                <option value="a4">{t('addFiles.sizeA4')}</option>
                <option value="letter">{t('addFiles.sizeLetter')}</option>
              </select>
            </label>
            <label class={[field, 'label-3']}>
              <span class="fieldset-label-text">{t('addFiles.margin')}</span>
              <NumberInput
                min={0}
                max={50}
                disabled={options.imagePage === 'fit'}
                bind:value={
                  () => options.imageMargin,
                  (n) => (options.imageMargin = Math.max(0, Math.min(50, n)))
                }
              />
            </label>
          </fieldset>
        {/if}
        {#if kinds.has('html') || kinds.has('markdown')}
          <fieldset class="item-text">
            <legend class="legend">{t('addFiles.webPages')}</legend>
            <label class={field}>
              <span class="fieldset-label-text">{t('addFiles.paper')}</span>
              <select class={input} bind:value={options.paper}>
                <option value="a4">{t('addFiles.sizeA4')}</option>
                <option value="letter">{t('addFiles.sizeLetter')}</option>
              </select>
            </label>
          </fieldset>
        {/if}
      </div>
    {/if}

    {#if mode === 'insert'}
      <fieldset class="item-text">
        <legend class="legend">{t('addFiles.position')}</legend>
        <div class="fieldset-row">
          {#each [{ value: 'start', label: t('addFiles.atStart') }, { value: 'end', label: t('addFiles.atEnd') }, { value: 'before', label: t('addFiles.before') }, { value: 'after', label: t('addFiles.after') }] as option (option.value)}
            <label class="fieldset-row-label">
              <input
                type="radio"
                name="add-files-where"
                value={option.value}
                bind:group={where}
                class="radio-input"
                data-testid={`add-files-${option.value}`}
              />
              {option.label}
            </label>
          {/each}
          <label class="label-4">
            <span class="label-text">{t('status.page')}</span>
            <NumberInput
              min={1}
              max={Math.max(1, pageCount)}
              disabled={where === 'start' || where === 'end'}
              data-testid="add-files-page"
              bind:value={
                () => page,
                (n) => (page = Math.max(1, Math.min(Math.max(1, pageCount), Math.round(n))))
              }
            />
          </label>
        </div>
      </fieldset>
    {/if}
  </div>
  <div class="row-2">
    <span class="add-files-total" data-testid="add-files-total">
      {total !== null && entries.length ? t('addFiles.total', { count: total }) : ''}
    </span>
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" onclick={submit} disabled={!ready} testId="add-files-submit">
      {mode === 'create' ? t('addFiles.create') : t('addFiles.insert')}
    </Button>
  </div>
</Modal>

<style>
  .file-drop {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    border-radius: var(--radius-md);
  }

  .drag-over {
    outline-style: dashed;
    outline-width: 2px;
    outline-color: var(--accent);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .add-files-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    border-radius: var(--radius-md);
    border-style: dashed;
    border-width: 2px;
    border-color: var(--border-strong);
    padding-inline: 1rem;
    padding-block: 1.5rem;
    text-align: center;
  }

  .text {
    font-size: 14px;
    font-weight: 500;
    color: var(--text);
  }

  .box-text {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .list {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    text-align: left;
  }

  @media (width >= 480px) {
    .list {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .item {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: 0.25rem;
    background-color: var(--surface-subtle);
    padding: 0.5rem;
  }

  .item-text {
    min-width: 0;
  }

  .item-text-text {
    display: block;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .text-2 {
    display: block;
    font-size: 11px;
    overflow-wrap: break-word;
    color: var(--text-muted);
  }

  .text-3 {
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .add-files-list {
    display: flex;
    max-height: 45dvh;
    flex-direction: column;
    gap: 0.25rem;
    overflow-y: auto;
    padding-right: 0.25rem;
  }

  .add-files-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
    padding: 0.375rem;
  }

  .add-files-row-on {
    border-top-style: solid;
    border-top-width: 2px;
    border-top-color: var(--accent);
  }

  .add-files-list-add-files-row-on {
    border-bottom-style: solid;
    border-bottom-width: 2px;
    border-bottom-color: var(--accent);
  }

  .button {
    cursor: grab;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-tertiary);
  }

  @media (hover: hover) {
    .button:hover {
      color: var(--text);
      background-color: var(--bg-hover-subtle);
    }
  }

  .add-files-row-row {
    display: flex;
    height: 3rem;
    width: 2.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
  }

  .image {
    max-height: 100%;
    max-width: 100%;
    object-fit: contain;
  }

  .box {
    min-width: 0;
    flex: 1;
    font-size: 13px;
    color: var(--text);
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .label-text {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .select {
    width: auto;
  }

  .add-files-row-box {
    min-width: 0;
    flex: 1;
  }

  .add-files-row-box-box {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text);
  }

  .box-2 {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--text-muted);
  }

  .add-files-row-label {
    width: 9rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .label-2 {
    width: 7rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .range-error {
    border-color: oklch(63.7% 0.237 25.331);
  }

  .add-files-remove {
    cursor: pointer;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .add-files-remove:hover {
      color: var(--text);
      background-color: var(--bg-hover-subtle);
    }
  }

  .add-files-row-text {
    width: 100%;
    padding-left: 3rem;
    font-size: 11px;
    color: var(--warning);
  }

  .alert {
    width: 100%;
    padding-left: 3rem;
    font-size: 11px;
    color: var(--danger);
  }

  .add-files-skipped {
    font-size: 12px;
    color: var(--warning);
  }

  .grid-box {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .grid-box {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .fieldset {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .legend {
    margin-bottom: 0.25rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .fieldset-label {
    flex: 1;
  }

  .fieldset-label-text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .label-3 {
    width: 6rem;
  }

  .fieldset-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 1rem;
    row-gap: 0.25rem;
    font-size: 13px;
    color: var(--text);
  }

  .fieldset-row-label {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
  }

  .radio-input {
    height: 0.875rem;
    width: 0.875rem;
  }

  .label-4 {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .row-2 {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .add-files-total {
    margin-right: auto;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
