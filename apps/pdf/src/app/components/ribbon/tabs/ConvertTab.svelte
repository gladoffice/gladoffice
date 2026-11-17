<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import {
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
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { convertActions } from '@/app/convert/convertActions';

  const document = watch(documentStore);
  const hasDoc = $derived(document.current.doc !== null);
  const openDialog = uiStore.getState().openDialog;
  const d = $derived(!hasDoc);
</script>

<RibbonGroup label={t('ribbon.groups.fromPdf')} icon={FileOutput}>
  <RibbonButton
    icon={FileText}
    label={t('ribbon.convert.toWord')}
    command="ribbon.convert.toWord"
    hint={t('ribbon.hints.toWord')}
    disabled={d}
    onclick={() => void convertActions.toOffice('docx')}
    testId="convert-to-word"
  />
  <RibbonButton
    icon={FileSpreadsheet}
    label={t('ribbon.convert.toExcel')}
    command="ribbon.convert.toExcel"
    disabled={d}
    onclick={() => void convertActions.toOffice('xlsx')}
    testId="convert-to-excel"
  />
  <RibbonButton
    icon={Presentation}
    label={t('ribbon.convert.toPowerPoint')}
    command="ribbon.convert.toPowerPoint"
    disabled={d}
    onclick={() => void convertActions.toOffice('pptx')}
    testId="convert-to-powerpoint"
  />
  <RibbonButton
    icon={FileImage}
    label={t('ribbon.convert.toImages')}
    command="ribbon.convert.toImages"
    disabled={d}
    onclick={() => openDialog('toImages')}
    testId="convert-to-images"
  />
  <RibbonButton
    icon={TextQuote}
    label={t('ribbon.convert.toText')}
    command="ribbon.convert.toText"
    disabled={d}
    onclick={() => void convertActions.toText()}
    testId="convert-to-text"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.ocr')} icon={ScanText}>
  <RibbonButton
    icon={ScanText}
    label={t('ribbon.convert.ocr')}
    command="ribbon.convert.ocr"
    hint={t('ribbon.hints.ocr')}
    disabled={d}
    onclick={() => openDialog('ocr')}
    testId="convert-ocr"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.extract')} icon={Images}>
  <RibbonButton
    icon={Images}
    label={t('ribbon.convert.extractImages')}
    command="ribbon.convert.extractImages"
    disabled={d}
    onclick={() => openDialog('extractImages')}
    testId="convert-extract-images"
  />
  <RibbonButton
    icon={TextQuote}
    label={t('ribbon.convert.extractText')}
    command="ribbon.convert.extractText"
    disabled={d}
    onclick={() => openDialog('extractText')}
    testId="convert-extract-text"
  />
</RibbonGroup>
