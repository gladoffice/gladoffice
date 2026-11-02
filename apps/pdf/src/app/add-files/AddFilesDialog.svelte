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
    class={['flex flex-col gap-3 rounded-md', dragOver && 'outline-2 outline-dashed outline-blue-500']}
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
    <div class="flex flex-wrap gap-2">
      <Button onclick={choose} testId="add-files-choose">{t('addFiles.addFiles')}</Button>
      <Button
        onclick={() => (entries = addBlank(entries, 1, mode === 'insert' && hasDoc ? 'current' : 'a4'))}
        testId="add-files-blank">{t('addFiles.addBlank')}</Button
      >
    </div>

    {#if entries.length === 0}
      <div
        class="flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-slate-300 px-4 py-6 text-center"
        data-testid="add-files-empty"
      >
        <Icon icon={Upload} size={28} class="text-slate-400" />
        <div>
          <p class="text-[14px] font-medium text-slate-800">{t('addFiles.emptyTitle')}</p>
          <p class="text-[12px] text-slate-600">{t('addFiles.emptyText')}</p>
        </div>
        <ul class="grid w-full grid-cols-2 gap-2 text-left min-[480px]:grid-cols-4">
          {#each SOURCE_KINDS as kind (kind)}
            <li class="flex items-start gap-2 rounded bg-slate-50 p-2">
              <Icon icon={KIND_ICONS[kind]} size={18} class="mt-0.5 shrink-0 text-slate-500" />
              <span class="min-w-0">
                <span class="block text-[12px] font-medium text-slate-800">
                  {t(`addFiles.kinds.${kind}`)}
                </span>
                <span class="block break-words text-[11px] text-slate-500">
                  {SOURCE_EXTENSIONS[kind].join(', ')}
                </span>
              </span>
            </li>
          {/each}
          <li class="flex items-start gap-2 rounded bg-slate-50 p-2">
            <Icon icon={FilePlus} size={18} class="mt-0.5 shrink-0 text-slate-500" />
            <span class="text-[12px] font-medium text-slate-800">{t('addFiles.kinds.blank')}</span>
          </li>
        </ul>
      </div>
    {:else}
      <ol
        class="flex max-h-[45dvh] flex-col gap-1 overflow-y-auto pr-1"
        data-testid="add-files-list"
      >
        {#each entries as entry, i (entry.id)}
          <li
            class={[
              'flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white p-1.5',
              dropRow === i && 'border-t-2 border-t-blue-500',
              dropRow === entries.length && i === entries.length - 1 && 'border-b-2 border-b-blue-500',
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
              class="cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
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
              class="flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-white"
              aria-hidden="true"
            >
              {#if thumbs[entry.id]}
                <img src={thumbs[entry.id]} alt="" class="max-h-full max-w-full object-contain" />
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
              <div class="min-w-0 flex-1 text-[13px] text-slate-800">{t('addFiles.kinds.blank')}</div>
              <label class="flex items-center gap-1 text-[12px] text-slate-600">
                <span class="sr-only">{t('addFiles.blankCount')}</span>
                <NumberInput
                  class="w-16"
                  min={1}
                  max={500}
                  data-testid="add-files-blank-count"
                  bind:value={
                    () => blank.count,
                    (n) => (entries = updateEntry<BlankEntry>(entries, blank.id, { count: clampCount(n) }))
                  }
                />
              </label>
              <label class="text-[12px] text-slate-600">
                <span class="sr-only">{t('addFiles.blankSize')}</span>
                <select
                  class={[input, 'w-auto']}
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
              <div class="min-w-0 flex-1">
                <div class="truncate text-[13px] text-slate-800" title={file.name}>
                  {file.current ? t('addFiles.thisDocument') : file.name}
                </div>
                <div class="truncate text-[11px] text-slate-500">{describe(file)}</div>
              </div>
              {#if file.locked}
                <label class="w-36 text-[12px] text-slate-600">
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
                <label class="w-28 text-[12px] text-slate-600">
                  <span class="sr-only">{t('addFiles.range')}</span>
                  <input
                    class={[input, rangeError(file) && 'border-red-500']}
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
              class="cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              onclick={() => (entries = removeEntry(entries, entry.id))}
              ><Icon icon={X} size={16} /></button
            >
            {#if entry.type === 'file' && entry.locked}
              <p id={`${entry.id}-lock`} class="w-full pl-12 text-[11px] text-amber-700">
                {entry.password ? t('addFiles.passwordWrong') : t('addFiles.passwordNeeded')}
              </p>
            {:else if rangeMessage(entry)}
              <p class="w-full pl-12 text-[11px] text-red-600" role="alert">
                {rangeMessage(entry)}
              </p>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}

    {#if skipped.length}
      <p class="text-[12px] text-amber-700" role="status" data-testid="add-files-skipped">
        {t('addFiles.skipped', { names: skipped.join(', ') })}
      </p>
    {/if}

    {#if kinds.has('image') || kinds.has('html') || kinds.has('markdown')}
      <div class="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        {#if kinds.has('image')}
          <fieldset class="flex min-w-0 flex-wrap gap-2">
            <legend class="mb-1 text-[12px] font-medium text-slate-700">{t('addFiles.pictures')}</legend>
            <label class={[field, 'flex-1']}>
              <span class="mb-1 block">{t('addFiles.imagePage')}</span>
              <select class={input} bind:value={options.imagePage} data-testid="add-files-image-page">
                <option value="fit">{t('addFiles.imageFit')}</option>
                <option value="a4">{t('addFiles.sizeA4')}</option>
                <option value="letter">{t('addFiles.sizeLetter')}</option>
              </select>
            </label>
            <label class={[field, 'w-24']}>
              <span class="mb-1 block">{t('addFiles.margin')}</span>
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
          <fieldset class="min-w-0">
            <legend class="mb-1 text-[12px] font-medium text-slate-700">{t('addFiles.webPages')}</legend>
            <label class={field}>
              <span class="mb-1 block">{t('addFiles.paper')}</span>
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
      <fieldset class="min-w-0">
        <legend class="mb-1 text-[12px] font-medium text-slate-700">{t('addFiles.position')}</legend>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-700">
          {#each [{ value: 'start', label: t('addFiles.atStart') }, { value: 'end', label: t('addFiles.atEnd') }, { value: 'before', label: t('addFiles.before') }, { value: 'after', label: t('addFiles.after') }] as option (option.value)}
            <label class="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="add-files-where"
                value={option.value}
                bind:group={where}
                class="h-3.5 w-3.5"
                data-testid={`add-files-${option.value}`}
              />
              {option.label}
            </label>
          {/each}
          <label class="flex items-center gap-1.5">
            <span class="sr-only">{t('status.page')}</span>
            <NumberInput
              class="w-16"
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
  <div class="mt-4 flex flex-wrap items-center justify-end gap-2">
    <span class="mr-auto text-[12px] text-slate-500" data-testid="add-files-total">
      {total !== null && entries.length ? t('addFiles.total', { count: total }) : ''}
    </span>
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="primary" onclick={submit} disabled={!ready} testId="add-files-submit">
      {mode === 'create' ? t('addFiles.create') : t('addFiles.insert')}
    </Button>
  </div>
</Modal>
