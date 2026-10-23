<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { normalizeLang } from '@gladoffice/i18n';
  import type { Reply } from '@gladoffice/platform';
  import type { AgentPanelLaunchPreset } from '@gladoffice/ai-web/agent-panel-launch';
  import {
    loadPdfAgentEntryLabels,
    loadPdfAgentPresets,
  } from '@gladoffice/ai-web/agent-panel-pdf-presets';
  import { createAgentPanelLocale } from '@gladoffice/ai-web/agent-panel-locale';
  import { useUiStore } from '@/app/stores/uiStore';
  import PdfAgentActions from './PdfAgentActions.svelte';
  import { type PdfAgentEntrySnapshot, type PdfPreparedAgentAction } from './pdf-agent-entry';

  import { lang } from '@/web-svelte/reactive';
  interface Labels {
    lang: string;
    ask: string;
    presetsLabel: string;
    actionFailed: string;
    presets: readonly AgentPanelLaunchPreset[];
  }
  let { entry, mode }: { entry: PdfAgentEntrySnapshot; mode: 'ribbon' | 'selection' } = $props();
  let labels: Labels | null = $state.raw(null);
  let prepared: Reply<PdfPreparedAgentAction> | null = null;
  const language = $derived(lang());
  $effect(() => {
    let cancelled = false;
    const locale = createAgentPanelLocale();
    const lang = normalizeLang(language);
    void Promise.all([
      loadPdfAgentPresets(lang),
      loadPdfAgentEntryLabels(lang),
      locale.changeLanguage(lang),
    ])
      .then(([presets, strings, changed]) => {
        if (cancelled || !changed) return;
        labels = {
          lang,
          presets,
          ask: strings.ask,
          presetsLabel: locale.snapshot.strings.presets,
          actionFailed: locale.snapshot.strings.actionFailed,
        };
      })
      .catch(() => {
        /* Keep the last complete trusted dictionary on a failed local load. */
      });
    return () => {
      cancelled = true;
      locale.dispose();
    };
  });
</script>

{#if labels}
  <PdfAgentActions
    {...labels}
    {mode}
    hasSelection={!!entry.selection}
    canModify={entry.canModify}
    canFillForms={entry.canFillForms}
    onPrepare={() => (prepared = entry.prepare())}
    onAction={(action) => {
      const captured = prepared ?? entry.prepare();
      prepared = null;
      try {
        const result = captured.ok ? entry.request(captured.value, action) : captured;
        if (!result.ok) useUiStore.getState().toast('error', labels!.actionFailed);
      } catch {
        useUiStore.getState().toast('error', labels!.actionFailed);
      }
    }}
  />
{/if}
