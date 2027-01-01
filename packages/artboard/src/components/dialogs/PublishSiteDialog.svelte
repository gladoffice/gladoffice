<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { htmlLang } from '@gladoffice/i18n'
  import { copyText } from '@gladoffice/platform/error-report'
  import type { PublishedSites } from '@gladoffice/platform/site-place'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import { htmlExport, projectExport } from '../../export/dialog-exports'
  import { slugify } from '../../export/html/assets'
  import { locale } from '../../i18n'
  import { t } from '../../publish/strings'
  import type { Sent } from '../../publish/target'
  import { publishTargets } from '../../publish/targets'
  import { withoutGenerated } from '../../site/standard'
  import { editor } from '../../store/editorStore.svelte'
  import { exportStem } from '../../utils/first-title'
  import { getEditorConfig } from '../config'
  import { confirmReplacedFonts, toast } from '../overlays.svelte'
  import Modal from '../ui/Modal.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Export › Publish… (docs/spec/publish-site.md, 1): the export, the progress and the address;
   * where the site goes and what that asks for is the target's (`../../publish/`).
   */
  const config = getEditorConfig()
  const targets = untrack(() =>
    publishTargets(
      editor.doc.site?.publish ?? {},
      editor.doc.id,
      slugify(exportStem(editor.doc, editor)).replace(/-+$/, ''),
    ),
  )
  let chosen = $state(targets[0]?.id)
  const target = $derived(targets.find(({ id }) => id === chosen))

  let working = $state(false)
  /** Cancel was pressed: during the export the target has nothing to stop yet */
  let stopped = false
  let sent = $state.raw<Sent | null>(null)
  let failure = $state<string | null>(null)
  let done = $state.raw<{ address: string; note?: string; said?: string } | null>(null)
  const online = $derived(done?.said ?? t('Your website is online.'))
  let copied = $state(false)
  $effect(() => (working ? config.onBusy?.(t('Publishing…')) : undefined))

  // shell.md, Closing never cancels silently: only Cancel stops a publish
  const dismiss = () => {
    if (!working) ui.dialog = null
  }
  const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

  /** it is no edit: undoing one does not take the site off the web */
  function remember(id: string, record: PublishedSites) {
    if (editor.doc.id !== id) return
    editor.outside((doc) => {
      doc.site = { ...doc.site, publish: { ...doc.site?.publish, ...record } }
    })
  }

  async function publish() {
    if (working || !target?.ready) return
    failure = target.problem()
    if (failure) return
    working = true
    stopped = false
    sent = null
    try {
      await nextPaint()
      await editor.standard.namePosts()
      const doc = withoutGenerated(editor.documentNow)
      if (config.confirm && !(await confirmReplacedFonts(doc, 'html', config.confirm))) return
      let missing: string[] = []
      const options = {
        uiLang: htmlLang(locale.current),
        loadScheme: () => editor.loadScheme(),
        onMissingFonts: (families: string[]) => void (missing = families),
      }
      const { blob } =
        target.form === 'folder'
          ? await htmlExport(doc, '', 'site', { ...options, format: 'folder' })
          : await projectExport(
              target.form,
              doc,
              slugify(exportStem(editor.doc, editor)),
              'site',
              options,
            )
      const zip = new Uint8Array(await blob.arrayBuffer())
      if (stopped) return
      const outcome = await target.publish(zip, (now) => (sent = now))
      if (outcome.record) remember(doc.id, outcome.record)
      if ('failure' in outcome) return void (failure = outcome.failure)
      done = outcome
      if (missing.length)
        toast(
          t('Exported. Not embedded, so other devices may show another font: {fonts}', {
            fonts: missing.join(', '),
          }),
          { duration: 8000 },
        )
    } catch (error) {
      console.error(error)
      failure = t('Publishing failed: {error}', { error: messageOf(error) })
    } finally {
      working = false
      sent = null
    }
  }

  function cancel() {
    stopped = true
    target?.cancel()
  }

  async function forget() {
    failure = null
    await target?.forget().catch((error: unknown) => {
      failure = t('The token could not be removed: {error}', { error: messageOf(error) })
    })
  }
</script>

<Modal open={ui.dialog === 'publish-site'} onClose={dismiss} title={t('Publish')}>
  <form
    class="publish"
    data-publish-site
    novalidate
    onsubmit={(event) => {
      event.preventDefault()
      void publish()
    }}
  >
    <!-- there before its words, or they are not read; not each file, which would never end -->
    <p class="sr-only" role="status" data-publish-said>
      {done ? online : sent ? t('Publishing…') : working ? t('Preparing the files…') : ''}
    </p>
    {#if done}
      <p aria-hidden="true">{online}</p>
      <p class="address" data-publish-address>{done.address}</p>
      {#if done.note}<p class="note">{done.note}</p>{/if}
      {#if target?.Done}<target.Done target={target as never} />{/if}
    {:else if target}
      {#if targets.length > 1}
        <Segmented
          label={t('Publish')}
          options={targets.map(({ id, label }) => ({ value: id, label }))}
          value={target.id}
          onChange={(id) => {
            chosen = id
            failure = null
          }}
          disabled={working}
        />
      {/if}
      <target.Fields target={target as never} disabled={working} />
      <p class="note">{t('Anyone on the internet can open the site.')}</p>
      {#if working}
        <p class="note" data-publish-progress>
          {sent
            ? t('{done} of {total} files sent', { done: sent.done, total: sent.total })
            : t('Preparing the files…')}
        </p>
      {/if}
    {/if}
    {#if target?.articles && !working}
      <p class="note">
        <a href={target.articles} target="_top" data-publish-articles>{t('Edit articles…')}</a>
      </p>
    {/if}
    {#if failure}
      <p class="failure" role="alert" data-publish-failure>{failure}</p>
    {/if}
    <div class="gladoffice-dialog-actions">
      {#if target?.kept && !working}
        <button type="button" class="forget" data-publish-forget onclick={() => void forget()}
          >{t('Forget token')}</button
        >
      {/if}
      {#if done}
        <button
          type="button"
          data-publish-copy
          onclick={async () => (copied = await copyText(done!.address))}
          >{copied ? t('Copied') : t('Copy')}</button
        >
        <a
          class="open gladoffice-dialog-primary"
          href={done.address}
          target="_blank"
          rel="noopener noreferrer"
          data-publish-open>{t('Open')}</a
        >
      {:else if working}
        <button type="button" data-publish-cancel onclick={cancel}>{t('Cancel')}</button>
      {:else}
        <button
          type="submit"
          class="gladoffice-dialog-primary"
          disabled={!target?.ready}
          data-publish-go>{t('Publish')}</button
        >
      {/if}
    </div>
  </form>
</Modal>

<style>
  .publish {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  /* the targets' fields too */
  .publish :global {
    p {
      margin: 0;
      font-size: 0.875rem;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }

    .label {
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--color-ink-500);
    }

    input {
      border: 1px solid var(--color-ink-200);
      border-radius: 0.5rem;
      background-color: var(--color-surface);
      color: var(--color-ink-800);
      padding: 0.375rem 0.5rem;
      font: inherit;
      font-size: 0.875rem;
    }

    .note {
      font-size: 0.8125rem;
      color: var(--color-ink-600);
    }

    .note a {
      color: var(--accent);
      text-decoration: underline;
    }
  }

  .address {
    overflow-wrap: anywhere;
    user-select: text;
    font-weight: 600;
  }

  .failure {
    color: var(--danger);
    overflow-wrap: anywhere;
  }

  .forget {
    margin-inline-end: auto;
  }

  /* a link among the actions looks as their buttons do (Modal.svelte) */
  .open {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    padding: 0 16px;
    border: 1px solid var(--accent);
    border-radius: var(--radius-md);
    font-size: var(--text-md);
    text-decoration: none;
  }
</style>
