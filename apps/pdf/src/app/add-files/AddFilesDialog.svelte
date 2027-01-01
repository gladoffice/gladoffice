<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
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
  import { t } from '@/web-svelte/reactive';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { getPlatform, type OpenedFile } from '@/platform';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { readDocument } from '@/app/document/runDocumentOp';
  import Button from '@/app/components/dialogs/Button.svelte';
  import Modal from '@/app/components/dialogs/Modal.svelte';
  import NumberInput from '@/app/components/dialogs/NumberInput.svelte';
  import Select from '@gladoffice/ui/svelte/Select.svelte';
  import { field, input, selectField } from '@/app/components/dialogs/form';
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
  const close = whileMounted(() => onClose());
  const uid = $props.id();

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

  const docState = documentStore;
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
    // with its own security and password, so its copy permission is checked like any file's
    const bytes = await readDocument('addFiles', (_doc, current) => current);
    if (!bytes) return;
    const password = documentStore.getState().password;
    const name = docState.current.file?.name ?? t('addFiles.thisDocument');
    const result = addFiles([], [{ name: name.endsWith('.pdf') ? name : `${name}.pdf`, bytes }]);
    const entry: FileEntry = {
      ...(result.entries[0] as FileEntry),
      current: true,
      ...(password ? { password } : {}),
    };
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
      if (done) close();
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
    <div class="add-buttons">
      <Button onclick={choose} testId="add-files-choose">{t('addFiles.addFiles')}</Button>
      <Button
        onclick={() =>
          (entries = addBlank(entries, 1, mode === 'insert' && hasDoc ? 'current' : 'a4'))}
        testId="add-files-blank">{t('addFiles.addBlank')}</Button
      >
    </div>

    {#if entries.length === 0}
      <div class="add-files-empty" data-testid="add-files-empty">
        <Icon icon={Upload} size={28} class="empty-icon" />
        <div>
          <p class="empty-title">{t('addFiles.emptyTitle')}</p>
          <p class="empty-text">{t('addFiles.emptyText')}</p>
        </div>
        <ul class="kinds">
          {#each SOURCE_KINDS as kind (kind)}
            <li class="kind">
              <Icon icon={KIND_ICONS[kind]} size={18} class="kind-icon" />
              <span class="kind-text">
                <span class="kind-name">
                  {t(`addFiles.kinds.${kind}`)}
                </span>
                <span class="kind-extensions">
                  {SOURCE_EXTENSIONS[kind].join(', ')}
                </span>
              </span>
            </li>
          {/each}
          <li class="kind">
            <Icon icon={FilePlus} size={18} class="kind-icon" />
            <span class="kind-blank">{t('addFiles.kinds.blank')}</span>
          </li>
        </ul>
      </div>
    {:else}
      <ol class="add-files-list" data-testid="add-files-list">
        {#each entries as entry, i (entry.id)}
          <li
            class={[
              'add-files-row',
              dropRow === i && 'drop-before',
              dropRow === entries.length && i === entries.length - 1 && 'drop-after',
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
              class="grip"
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
                  button
                    .closest('ol')
                    ?.querySelectorAll<HTMLButtonElement>('[draggable="true"]')
                    .item(to)
                    ?.focus(),
                );
              }}><Icon icon={GripVertical} size={16} /></button
            >
            <div class="thumb" aria-hidden="true">
              {#if thumbs[entry.id]}
                <img src={thumbs[entry.id]} alt="" class="thumb-image" />
              {:else}
                <Icon
                  icon={entry.type === 'blank' ? FileIcon : KIND_ICONS[entry.kind]}
                  size={18}
                  class="thumb-icon"
                />
              {/if}
            </div>
            {#if entry.type === 'blank'}
              {@const blank = entry as BlankEntry}
              <div class="blank-name">{t('addFiles.kinds.blank')}</div>
              <label class="file-count">
                <span class="sr-only">{t('addFiles.blankCount')}</span>
                <NumberInput
                  min={1}
                  max={500}
                  data-testid="add-files-blank-count"
                  bind:value={
                    () => blank.count,
                    (n) =>
                      (entries = updateEntry<BlankEntry>(entries, blank.id, {
                        count: clampCount(n),
                      }))
                  }
                />
              </label>
              <div class="size-label">
                <Select
                  label={t('addFiles.blankSize')}
                  value={blank.size}
                  options={[
                    ...(mode === 'insert' && hasDoc
                      ? [{ value: 'current' as const, label: t('addFiles.sizeCurrent') }]
                      : []),
                    { value: 'a4' as const, label: t('addFiles.sizeA4') },
                    { value: 'letter' as const, label: t('addFiles.sizeLetter') },
                  ]}
                  onchange={(event) =>
                    (entries = updateEntry<BlankEntry>(entries, blank.id, {
                      size: event.currentTarget.value as BlankEntry['size'],
                    }))}
                />
              </div>
            {:else}
              {@const file = entry as FileEntry}
              <div class="file">
                <div class="file-name" title={file.name}>
                  {file.current ? t('addFiles.thisDocument') : file.name}
                </div>
                <div class="file-info">{describe(file)}</div>
              </div>
              {#if file.locked}
                <label class="password">
                  <span class="sr-only">{t('addFiles.password')}</span>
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
                <label class="range">
                  <span class="sr-only">{t('addFiles.range')}</span>
                  <input
                    class={input}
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
              <p id={`${entry.id}-lock`} class="lock-note">
                {entry.password ? t('addFiles.passwordWrong') : t('addFiles.passwordNeeded')}
              </p>
            {:else if rangeMessage(entry)}
              <p class="range-note" role="alert">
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
      <div class="options-grid">
        {#if kinds.has('image')}
          <fieldset class="picture-options">
            <legend class="legend">{t('addFiles.pictures')}</legend>
            <div class={[selectField, 'image-page']}>
              <span class="field-caption" id="{uid}-image-page">{t('addFiles.imagePage')}</span>
              <Select
                bind:value={options.imagePage}
                labelledby="{uid}-image-page"
                data-testid="add-files-image-page"
                options={[
                  { value: 'fit' as const, label: t('addFiles.imageFit') },
                  { value: 'a4' as const, label: t('addFiles.sizeA4') },
                  { value: 'letter' as const, label: t('addFiles.sizeLetter') },
                ]}
              />
            </div>
            <label class={[field, 'margin']}>
              <span class="field-caption">{t('addFiles.margin')}</span>
              <NumberInput
                min={0}
                max={50}
                unit="mm"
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
          <fieldset class="options">
            <legend class="legend">{t('addFiles.webPages')}</legend>
            <div class={selectField}>
              <span class="field-caption" id="{uid}-paper">{t('addFiles.paper')}</span>
              <Select
                bind:value={options.paper}
                labelledby="{uid}-paper"
                options={[
                  { value: 'a4' as const, label: t('addFiles.sizeA4') },
                  { value: 'letter' as const, label: t('addFiles.sizeLetter') },
                ]}
              />
            </div>
          </fieldset>
        {/if}
      </div>
    {/if}

    {#if mode === 'insert'}
      <fieldset class="options">
        <legend class="legend">{t('addFiles.position')}</legend>
        <div class="positions">
          {#each [{ value: 'start', label: t('addFiles.atStart') }, { value: 'end', label: t('addFiles.atEnd') }, { value: 'before', label: t('addFiles.before') }, { value: 'after', label: t('addFiles.after') }] as option (option.value)}
            <label class="position">
              <input
                type="radio"
                name="add-files-where"
                value={option.value}
                bind:group={where}
                class="radio"
                data-testid={`add-files-${option.value}`}
              />
              {option.label}
            </label>
          {/each}
          <label class="page">
            <span class="sr-only">{t('status.page')}</span>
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
  <div class="footer gladoffice-dialog-actions">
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

  .add-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .file-drop :global(.empty-icon),
  .file-drop :global(.thumb-icon) {
    color: var(--text-tertiary);
  }

  .file-drop :global(.kind-icon) {
    margin-top: 0.125rem;
    flex-shrink: 0;
    color: var(--text-muted);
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

  .empty-title {
    font-size: 14px;
    font-weight: 500;
    color: var(--text);
  }

  .empty-text,
  .size-label {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .kinds {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    text-align: start;
  }

  @media (width >= 480px) {
    .kinds {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .kind {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: 0.25rem;
    background-color: var(--surface-subtle);
    padding: 0.5rem;
  }

  .kind-text,
  .options {
    min-width: 0;
  }

  .kind-name {
    display: block;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .kind-extensions {
    display: block;
    font-size: 11px;
    overflow-wrap: break-word;
    color: var(--text-muted);
  }

  .kind-blank {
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

  .drop-before {
    border-top-style: solid;
    border-top-width: 2px;
    border-top-color: var(--accent);
  }

  .drop-after {
    border-bottom-style: solid;
    border-bottom-width: 2px;
    border-bottom-color: var(--accent);
  }

  .grip {
    cursor: grab;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-tertiary);
  }

  @media (hover: hover) {
    .grip:hover {
      color: var(--text);
      background-color: var(--bg-hover-subtle);
    }
  }

  .thumb {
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

  .thumb-image {
    max-height: 100%;
    max-width: 100%;
    object-fit: contain;
  }

  .blank-name {
    min-width: 0;
    flex: 1;
    font-size: 13px;
    color: var(--text);
  }

  .file-count {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .sr-only {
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

  .file {
    min-width: 0;
    flex: 1;
  }

  .file-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text);
  }

  .file-info {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--text-muted);
  }

  .password {
    width: 9rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .range {
    width: 7rem;
    font-size: 12px;
    color: var(--text-secondary);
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

  .lock-note {
    width: 100%;
    padding-inline-start: 3rem;
    font-size: 11px;
    color: var(--warning);
  }

  .range-note {
    width: 100%;
    padding-inline-start: 3rem;
    font-size: 11px;
    color: var(--danger);
  }

  .add-files-skipped {
    font-size: 12px;
    color: var(--warning);
  }

  .options-grid {
    display: grid;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.75rem;
  }

  @media (width >= 480px) {
    .options-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .picture-options {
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

  .image-page {
    flex: 1;
  }

  .field-caption {
    margin-bottom: 0.25rem;
    display: block;
  }

  .margin {
    width: 6rem;
  }

  .positions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 1rem;
    row-gap: 0.25rem;
    font-size: 13px;
    color: var(--text);
  }

  .position {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
  }

  .radio {
    height: 0.875rem;
    width: 0.875rem;
  }

  .page {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .footer {
    align-items: center;
  }

  .add-files-total {
    margin-inline-end: auto;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
