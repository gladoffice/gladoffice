// SPDX-License-Identifier: Apache-2.0
import { useTranslation } from 'react-i18next';
import { normalizeLang } from '@gladoffice/i18n';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { useUiStore, type DialogRequest } from '@/app/stores/uiStore';
import type { ImageToolsSession } from '@/app/editor/image-tools-session';
import ImageTools from '@/web-svelte/ImageTools.svelte';

export function ImageToolsHost({ request }: { request: DialogRequest }) {
  const { t, i18n } = useTranslation();
  const mode = request.payload?.mode;
  const session = request.payload?.session as ImageToolsSession | undefined;
  if (!session || !['crop', 'cutout', 'opacity'].includes(String(mode))) return null;
  const tool = mode as 'crop' | 'cutout' | 'opacity';
  const labels = {
    title: t(`imageTools.${tool}`),
    cropHint: t('imageTools.cropHint'),
    preview: t('imageTools.preview'),
    cropSelection: t('imageTools.cropSelection'),
    topLeft: t('imageTools.topLeft'),
    topRight: t('imageTools.topRight'),
    bottomLeft: t('imageTools.bottomLeft'),
    bottomRight: t('imageTools.bottomRight'),
    tolerance: t('imageTools.tolerance'),
    opacityValue: t('imageTools.opacityValue'),
    unavailable: t('imageTools.unavailable'),
    apply: t('common.apply'),
    cancel: t('common.cancel'),
  };
  return (
    <SvelteFeature
      component={ImageTools}
      props={{
        session,
        mode: tool,
        labels,
        lang: normalizeLang(i18n.resolvedLanguage ?? i18n.language),
        returnFocus:
          request.payload?.returnFocus instanceof HTMLElement
            ? request.payload.returnFocus
            : undefined,
        onClose: () => {
          if (useUiStore.getState().dialog === request) useUiStore.getState().closeDialog();
        },
      }}
    />
  );
}
