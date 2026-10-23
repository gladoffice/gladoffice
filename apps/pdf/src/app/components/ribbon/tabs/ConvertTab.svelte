<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import {
    CodeXml,
    Files,
    FileImage,
    FileOutput,
    FileSpreadsheet,
    FileText,
    Images,
    Presentation,
    ScanText,
    TextQuote,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useUiStore } from '@/app/stores/uiStore';
  import { useFileActions } from '@/app/hooks/useFileActions';
  import { convertActions } from '@/app/convert/convertActions';

  const document = watch(useDocumentStore);
  const hasDoc = $derived(document.current.doc !== null);
  const openDialog = useUiStore.getState().openDialog;
  const { openGeneratedFile } = useFileActions();
  const d = $derived(!hasDoc);
  const openResult = async (p: Promise<{ name: string; bytes: Uint8Array } | null>) => {
    const file = await p;
    if (file) openGeneratedFile(file);
  };
</script>

<RibbonGroup label={t('ribbon.groups.toPdf')}>
  <RibbonButton
    icon={CodeXml}
    label={t('html.title')}
    onclick={() => openDialog('html')}
    testId="convert-html"
  />
  <RibbonButton
    icon={Images}
    label={t('ribbon.convert.fromImages')}
    onclick={() => void openResult(convertActions.fromImages())}
    testId="convert-from-images"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.fromPdf')}>
  <RibbonButton
    icon={FileText}
    label={t('ribbon.convert.toWord')}
    disabled={d}
    onclick={() => void convertActions.toOffice('docx')}
    testId="convert-to-word"
  />
  <RibbonButton
    icon={FileSpreadsheet}
    label={t('ribbon.convert.toExcel')}
    disabled={d}
    onclick={() => void convertActions.toOffice('xlsx')}
    testId="convert-to-excel"
  />
  <RibbonButton
    icon={Presentation}
    label={t('ribbon.convert.toPowerPoint')}
    disabled={d}
    onclick={() => void convertActions.toOffice('pptx')}
    testId="convert-to-powerpoint"
  />
  <RibbonButton
    icon={FileImage}
    label={t('ribbon.convert.toImages')}
    disabled={d}
    onclick={() => openDialog('toImages')}
    testId="convert-to-images"
  />
  <RibbonButton
    icon={TextQuote}
    label={t('ribbon.convert.toText')}
    disabled={d}
    onclick={() => void convertActions.toText()}
    testId="convert-to-text"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.ocr')}>
  <RibbonButton
    icon={ScanText}
    label={t('ribbon.convert.ocr')}
    disabled={d}
    onclick={() => openDialog('ocr')}
    testId="convert-ocr"
  />
</RibbonGroup>
<RibbonGroup label={t('batch.title')}>
  <RibbonButton
    icon={Files}
    label={t('batch.title')}
    onclick={() => openDialog('batch')}
    testId="convert-batch"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.extract')}>
  <RibbonButton
    icon={FileOutput}
    label={t('ribbon.convert.extractImages')}
    disabled={d}
    onclick={() => void convertActions.extractImages()}
    testId="convert-extract-images"
  />
  <RibbonButton
    icon={TextQuote}
    label={t('ribbon.convert.extractText')}
    disabled={d}
    onclick={() => openDialog('extractText')}
    testId="convert-extract-text"
  />
</RibbonGroup>
