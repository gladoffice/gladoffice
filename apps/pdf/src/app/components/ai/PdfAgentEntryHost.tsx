// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeLang } from '@gladoffice/i18n';
import type { Reply } from '@gladoffice/platform';
import type { AgentPanelLaunchPreset } from '@gladoffice/ai-web/agent-panel-launch';
import {
  loadPdfAgentEntryLabels,
  loadPdfAgentPresets,
} from '@gladoffice/ai-web/agent-panel-pdf-presets';
import { createAgentPanelLocale } from '@gladoffice/ai-web/agent-panel-locale';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { useUiStore } from '@/app/stores/uiStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import type { DeviceRect } from '@/engine/pdfium/coords';
import PdfAgentActions from './PdfAgentActions.svelte';
import {
  getPdfAgentEntry,
  subscribePdfAgentEntry,
  type PdfAgentEntrySnapshot,
  type PdfPreparedAgentAction,
} from './pdf-agent-entry';

interface Labels {
  lang: string;
  ask: string;
  presetsLabel: string;
  actionFailed: string;
  presets: readonly AgentPanelLaunchPreset[];
}
function PdfAgentControls({
  entry,
  mode,
}: {
  entry: PdfAgentEntrySnapshot;
  mode: 'ribbon' | 'selection';
}) {
  const { i18n } = useTranslation();
  const [labels, setLabels] = useState<Labels | null>(null);
  const prepared = useRef<Reply<PdfPreparedAgentAction> | null>(null);
  useEffect(() => {
    let cancelled = false;
    const locale = createAgentPanelLocale();
    const lang = normalizeLang(i18n.language);
    void Promise.all([
      loadPdfAgentPresets(lang),
      loadPdfAgentEntryLabels(lang),
      locale.changeLanguage(lang),
    ])
      .then(([presets, strings, changed]) => {
        if (cancelled || !changed) return;
        setLabels({
          lang,
          presets,
          ask: strings.ask,
          presetsLabel: locale.snapshot.strings.presets,
          actionFailed: locale.snapshot.strings.actionFailed,
        });
      })
      .catch(() => {
        /* Keep the last complete trusted dictionary on a failed local load. */
      });
    return () => {
      cancelled = true;
      locale.dispose();
    };
  }, [i18n.language]);
  if (!labels) return null;
  return (
    <SvelteFeature
      component={PdfAgentActions}
      props={{
        ...labels,
        mode,
        hasSelection: !!entry.selection,
        canModify: entry.canModify,
        canFillForms: entry.canFillForms,
        onPrepare() {
          prepared.current = entry.prepare();
        },
        onAction(action: { intent: 'compose' | 'send-preset'; presetId?: string }) {
          const captured = prepared.current ?? entry.prepare();
          prepared.current = null;
          try {
            const result = captured.ok ? entry.request(captured.value, action) : captured;
            if (!result.ok) useUiStore.getState().toast('error', labels.actionFailed);
          } catch {
            useUiStore.getState().toast('error', labels.actionFailed);
          }
        },
      }}
    />
  );
}
export function PdfRibbonAiHost() {
  const entry = useSyncExternalStore(subscribePdfAgentEntry, getPdfAgentEntry, getPdfAgentEntry);
  return entry.available ? <PdfAgentControls entry={entry} mode="ribbon" /> : null;
}
export function PdfSelectionAiHost({
  pageIndex,
  rects,
  zoom,
}: {
  pageIndex: number;
  rects: DeviceRect[];
  zoom: number;
}) {
  const entry = useSyncExternalStore(subscribePdfAgentEntry, getPdfAgentEntry, getPdfAgentEntry);
  const page = useDocumentStore((state) => state.pages[pageIndex]);
  if (!entry.available || entry.selection?.native.pageIndex !== pageIndex || !rects.length || !page)
    return null;
  const last = rects[rects.length - 1]!;
  return (
    <div
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      style={{
        position: 'absolute',
        zIndex: 30,
        left: Math.max(4, Math.min(last.left, page.width * zoom - 300)),
        top: Math.min(last.top + last.height + 6, page.height * zoom - 44),
        maxWidth: 'calc(100% - 8px)',
      }}
    >
      <PdfAgentControls entry={entry} mode="selection" />
    </div>
  );
}
