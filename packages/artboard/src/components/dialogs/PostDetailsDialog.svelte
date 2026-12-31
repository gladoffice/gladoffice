<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { whileMounted } from '@gladoffice/ui/while-mounted'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import { locale, t } from '../../i18n'
  import { today } from '../../site/standard'
  import { editor } from '../../store/editorStore.svelte'
  import { errorToast } from '../overlays.svelte'
  import Modal from '../ui/Modal.svelte'

  let { index, onClose }: { index: number; onClose: () => void } = $props()
  const done = whileMounted(() => onClose())
  const post = untrack(() => editor.doc.pages[index]!.post)
  let date = $state(post?.date ?? today())
  let author = $state(post?.author ?? '')
  let category = $state(post?.category ?? '')
  let tags = $state(post?.tags?.join(', ') ?? '')
  let draft = $state(!!post?.draft)

  let saving = false

  function save(event: SubmitEvent) {
    event.preventDefault()
    if (saving) return
    saving = true
    const tagList = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
    editor.standard
      .setPost(index, {
        date,
        author: author.trim() || undefined,
        category: category.trim() || undefined,
        tags: tagList.length ? tagList : undefined,
        excerpt: post?.excerpt,
        draft: draft || undefined,
        slug: post ? post.slug : '',
      })
      .then(done, (error) => errorToast(t('The design could not be changed.'), error))
      .finally(() => (saving = false))
  }
</script>

<Modal open={true} {onClose} title={t('Post details')}>
  <form class="post-details" onsubmit={save}>
    <!-- the shared date field: native date inputs differ across engines (shell.md, Dates
         are a shared field) -->
    <div class="field" data-post-date>
      <span aria-hidden="true">{t('Date')}</span>
      <DateField
        bind:value={date}
        lang={locale.current}
        label={t('Date')}
        labels={{
          choose: t('Choose a date'),
          previousMonth: t('Previous month'),
          nextMonth: t('Next month'),
        }}
        required
      />
    </div>
    <label class="field">
      <span>{t('Author')}</span>
      <input bind:value={author} />
    </label>
    <label class="field">
      <span>{t('Category')}</span>
      <input bind:value={category} />
    </label>
    <label class="field">
      <span>{t('Tags (comma separated)')}</span>
      <input bind:value={tags} />
    </label>
    <label class="artboard-toggle-row">
      <span class="artboard-option-label">{t('Draft')}</span>
      <input type="checkbox" bind:checked={draft} />
    </label>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={onClose}>{t('Cancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary">{t('Save')}</button>
    </div>
  </form>
</Modal>

<style>
  .post-details {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    color: var(--color-ink-500);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: calc(1 / 0.75);
  }

  .field input {
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.5rem;
    background-color: var(--color-surface);
    color: var(--color-ink-800);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 400;
  }

  .field :global(.date-field) {
    color: var(--color-ink-800);
    font-size: 0.875rem;
    font-weight: 400;
  }

  input[type='checkbox'] {
    accent-color: var(--color-brand-600);
    cursor: pointer;
  }

  button {
    cursor: pointer;
  }
</style>
