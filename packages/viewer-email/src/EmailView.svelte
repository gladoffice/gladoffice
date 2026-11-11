<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { text, uiLang, type Strings } from './i18n'
  import type { Attachment, Message } from './message'
  import { bodyDocument } from './sanitize'

  /**
   * A message (docs/spec/viewers.md, Email): its headers, its attachments and its body. An
   * HTML body is already sanitized and shows in a frame that runs no script and loads
   * nothing; links in it open in a new tab on a click.
   */
  let {
    message,
    html,
    lang,
    strings,
    date,
    onOpen,
    canOpen = () => true,
    onSave,
  }: {
    message: Message
    /** the sanitized HTML body */
    html: string | undefined
    lang: string
    strings: Strings
    date: (lang: string) => string
    onOpen: ((attachment: Attachment) => void) | undefined
    /** whether the shell opens this attachment in one of its editors or viewers */
    canOpen?: (attachment: Attachment) => boolean
    onSave: (attachment: Attachment) => void
  } = $props()

  const t = (key: keyof Strings, params?: Record<string, string>) =>
    text(strings, uiLang(lang), key, params)

  // the message's own look: document content, the same in both themes
  const PAGE_CSS =
    'html{background:#fff;color:#1f1f1f}body{margin:16px;font:14px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}'

  const rows = $derived(
    [
      ['from', message.from],
      ['to', message.to],
      ['cc', message.cc],
      ['date', date(lang)],
    ].filter(([, value]) => value) as [keyof Strings, string][],
  )

  function size(bytes: number): string {
    const [value, unit] =
      bytes < 1024
        ? [bytes, 'byte']
        : bytes < 1024 * 1024
          ? [bytes / 1024, 'kilobyte']
          : [bytes / 1024 / 1024, 'megabyte']
    return new Intl.NumberFormat(lang, {
      style: 'unit',
      unit,
      unitDisplay: 'short',
      maximumFractionDigits: unit === 'byte' ? 0 : 1,
    }).format(value)
  }
</script>

<article class="ve-message" data-email-message>
  <header class="ve-head">
    <h1 class="ve-subject" data-email-subject>{message.subject || t('noSubject')}</h1>
    <dl class="ve-rows">
      {#each rows as [key, value] (key)}
        <dt>{t(key)}</dt>
        <dd data-email-header={key}>{value}</dd>
      {/each}
    </dl>
    {#if message.attachments.length}
      <section class="ve-files" aria-label={t('attachments')}>
        <h2 class="ve-files-title">{t('attachments')}</h2>
        <ul>
          {#each message.attachments as attachment, i (i)}
            <li data-email-attachment>
              <span class="ve-file-name">{attachment.name}</span>
              <span class="ve-file-size">{size(attachment.bytes.length)}</span>
              {#if onOpen && canOpen(attachment)}
                <button
                  type="button"
                  aria-label={t('openAttachmentNamed', { name: attachment.name })}
                  onclick={() => onOpen(attachment)}>{t('openAttachment')}</button
                >
              {/if}
              <button
                type="button"
                aria-label={t('saveAttachmentNamed', { name: attachment.name })}
                onclick={() => onSave(attachment)}>{t('saveAttachment')}</button
              >
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </header>
  {#if html !== undefined}
    <iframe
      class="ve-body"
      title={t('body')}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerpolicy="no-referrer"
      srcdoc={bodyDocument(html, PAGE_CSS)}
      data-email-body
    ></iframe>
  {:else}
    <pre class="ve-body ve-text" data-email-body>{message.text ?? ''}</pre>
  {/if}
</article>

<style>
  .ve-message {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: var(--space-4);
    gap: var(--space-3);
    color: var(--text);
  }
  .ve-head {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .ve-subject {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .ve-rows {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    font-size: var(--text-sm);
  }
  .ve-rows dt {
    color: var(--text-muted);
  }
  .ve-rows dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .ve-files-title {
    margin: 0 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .ve-files ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .ve-files li {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .ve-file-name {
    overflow-wrap: anywhere;
  }
  .ve-file-size {
    color: var(--text-muted);
  }
  .ve-files button {
    cursor: pointer;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .ve-files button:hover {
    background: var(--bg-hover);
  }
  .ve-body {
    flex: 1;
    min-height: 240px;
    width: 100%;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-sizing: border-box;
  }
  .ve-text {
    margin: 0;
    padding: var(--space-3);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: inherit;
    overflow: auto;
  }
</style>
