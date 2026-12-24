<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Download, Paperclip, Plus, Trash2 } from 'lucide';
  import {
    addAttachment,
    deleteAttachment,
    listAttachments,
    type Attachment,
  } from '@/engine/pdfium/attachments';
  import { documentStore } from '@/app/stores/documentStore';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { getPlatform } from '@/platform';
  import { exportAttachment } from '@/app/document/exportActions';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { t } from '@/web-svelte/reactive';

  const document = documentStore;
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const items = $derived.by(() => {
    void revision;
    return doc ? listAttachments(doc) : [];
  });
  const fmtSize = (n: number) =>
    n > 1024 * 1024
      ? `${(n / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;

  async function add() {
    const files = await getPlatform().openFiles({
      multiple: true,
      filters: [{ name: 'All files', extensions: ['*'] }],
    });
    if (!files.length) return;
    await runDocumentOp(`attach: ${files.map((f) => f.name).join(', ')}`, (d) => {
      for (const f of files) addAttachment(d, f.name, f.bytes);
    });
  }
  async function save(a: Attachment) {
    if (!doc) return;
    await exportAttachment(doc, a, revision);
  }
  const remove = (a: Attachment) =>
    void runDocumentOp(`detach: ${a.name}`, (d) => deleteAttachment(d, a.index));
</script>

<div class="attachments" data-testid="attachments-panel">
  <div class="toolbar">
    <button
      type="button"
      title={t('panels.attachmentAdd')}
      aria-label={t('panels.attachmentAdd')}
      data-command="attachments.Add"
      onclick={() => void add()}
      disabled={!doc}
      class="add"><Icon icon={Plus} size={14} /></button
    >
  </div>
  <div class="list">
    {#if items.length === 0}
      <p class="empty">{t('panels.attachmentsEmpty')}</p>
    {:else}
      {#each items as a (a.index)}
        <div class="item" data-testid={`attachment-${a.index}`}>
          <Icon icon={Paperclip} size={12} class="clip" />
          <span class="name" title={a.description || a.name}>{a.name}</span>
          <span class="file-size">{fmtSize(a.size)}</span>
          <button
            type="button"
            title={t('panels.attachmentSave')}
            data-command="attachments.Save"
            onclick={() => void save(a)}
            class="action"
          >
            <Icon icon={Download} size={12} />
          </button>
          <button
            type="button"
            title={t('panels.attachmentDelete')}
            data-command="attachments.Delete"
            onclick={() => remove(a)}
            class="action"
          >
            <Icon icon={Trash2} size={12} />
          </button>
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .attachments {
    display: flex;
    height: 100%;
    flex-direction: column;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 0.125rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
  }

  .add {
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .add:hover {
      background-color: var(--border);
    }
  }

  .list {
    flex: 1;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .empty {
    padding: 0.5rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .item {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.25rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  @media (hover: hover) {
    .item:hover {
      background-color: var(--border);
    }
  }

  .item :global(.clip) {
    flex-shrink: 0;
    color: var(--text-muted);
  }

  .name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-size {
    font-size: 10px;
    color: var(--text-tertiary);
  }

  .action {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .action:hover {
      background-color: var(--surface);
    }
  }
</style>
