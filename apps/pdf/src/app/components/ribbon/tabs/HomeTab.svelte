<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import {
    Combine,
    FileText,
    FormInput,
    Hand,
    Highlighter,
    Minimize2,
    MousePointer2,
    PenLine,
    Plus,
    RotateCw,
    Search,
    Signature,
    SquarePen,
    StickyNote,
    Trash2,
    ZoomIn,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonMenuButton from '../RibbonMenuButton.svelte';
  import { viewStore, ZOOM_STEPS, type Tool } from '@/app/stores/viewStore';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { convertActions } from '@/app/convert/convertActions';
  import { formActions } from '@/app/forms/formActions';
  import { rotateEntries } from '@/app/document/pageActions';
  import { canModifyDocument } from '@/engine/pdfium/security';
  import { openEditTab } from '@/app/editor/editorSession';

  const view = viewStore;
  const document = documentStore;
  const annotation = annotationStore;
  const tool = $derived(view.current.tool);
  const zoom = $derived(view.current.zoom);
  const zoomMode = $derived(view.current.zoomMode);
  const { setTool, zoomIn, zoomOut, setZoomMode, setZoom } = viewStore.getState();
  const hasDoc = $derived(document.current.doc !== null);
  const pageCount = $derived(document.current.pages.length);
  const d = $derived(!hasDoc);
  const canModify = $derived.by(() => {
    const { doc } = document.current;
    return !!doc && !doc.isDisposed && canModifyDocument(doc);
  });
  const setFindOpen = annotationStore.getState().setFindOpen;
  const findOpen = $derived(annotation.current.findOpen);
  const openDialog = uiStore.getState().openDialog;
  const toggle = (next: Tool) => setTool(tool === next ? 'hand' : next);
  // Fill: the form's fields when it has any, else type anywhere on the page.
  const fill = async () => {
    if (!(await formActions.nextField())) setTool('textbox');
  };
</script>

<RibbonGroup label={t('ribbon.groups.browse')} icon={Hand}>
  <RibbonButton
    icon={Hand}
    label={t('ribbon.home.hand')}
    command="ribbon.home.hand"
    hint={t('ribbon.hints.hand')}
    active={tool === 'hand'}
    onclick={() => setTool('hand')}
    testId="tool-hand"
  />
  <RibbonButton
    icon={MousePointer2}
    label={t('ribbon.home.select')}
    command="ribbon.home.select"
    hint={t('ribbon.hints.select')}
    active={tool === 'select'}
    onclick={() => setTool('select')}
    testId="tool-select"
  />
  <RibbonMenuButton
    icon={ZoomIn}
    label={t('ribbon.home.zoom')}
    command="ribbon.home.zoom"
    hint={`${t('ribbon.hints.zoom')} (${Math.round(zoom * 100)}%)`}
    disabled={d}
    testId="home-zoom"
    entries={[
      { label: t('ribbon.home.zoomIn'), command: 'ribbon-menu.home.zoomIn', onSelect: zoomIn, testId: 'zoom-in' },
      { label: t('ribbon.home.zoomOut'), command: 'ribbon-menu.home.zoomOut', onSelect: zoomOut, testId: 'zoom-out' },
      'separator',
      {
        label: t('ribbon.home.fitWidth'), command: 'ribbon-menu.home.fitWidth',
        checked: zoomMode === 'fit-width',
        onSelect: () => setZoomMode('fit-width'),
        testId: 'zoom-fit-width',
      },
      {
        label: t('ribbon.home.fitPage'), command: 'ribbon-menu.home.fitPage',
        checked: zoomMode === 'fit-page',
        onSelect: () => setZoomMode('fit-page'),
        testId: 'zoom-fit-page',
      },
      { label: t('ribbon.home.actualSize'), command: 'ribbon-menu.home.actualSize', onSelect: () => setZoom(1), testId: 'zoom-actual' },
      'separator',
      ...ZOOM_STEPS.map((step) => ({
        label: `${Math.round(step * 100)}%`,
        command: `ribbon-menu.home.zoomStep.${Math.round(step * 100)}`,
        checked: zoomMode !== 'fit-width' && zoomMode !== 'fit-page' && step === zoom,
        onSelect: () => setZoom(step),
      })),
    ]}
  />
  <RibbonButton
    icon={Search}
    label={t('ribbon.home.search')}
    command="ribbon.home.search"
    hint={t('ribbon.hints.search')}
    disabled={d}
    active={findOpen}
    onclick={() => setFindOpen(!findOpen)}
    testId="home-find"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.pages')} icon={Plus}>
  <RibbonButton
    icon={Plus}
    label={t('ribbon.layout.insert')}
    command="ribbon.layout.insert"
    hint={t('ribbon.hints.insert')}
    disabled={d}
    onclick={() => openDialog('addFiles', { mode: 'insert' })}
    testId="home-insert"
  />
  <RibbonMenuButton
    icon={RotateCw}
    label={t('ribbon.layout.rotate')}
    command="ribbon.layout.rotate"
    hint={t('ribbon.hints.rotate')}
    disabled={d}
    testId="home-rotate"
    entries={rotateEntries()}
  />
  <RibbonButton
    icon={Trash2}
    label={t('ribbon.layout.delete')}
    command="ribbon.layout.delete"
    hint={t('ribbon.hints.delete')}
    disabled={!canModify || pageCount <= 1}
    onclick={() => openDialog('deletePages')}
    testId="home-delete"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.create')} icon={Combine}>
  <RibbonButton
    icon={Combine}
    label={t('ribbon.home.combine')}
    command="ribbon.home.combine"
    hint={t('ribbon.hints.combine')}
    onclick={() => openDialog('addFiles', { mode: 'create' })}
    testId="home-combine"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.export')} icon={FileText}>
  <RibbonButton
    icon={Minimize2}
    label={t('ribbon.layout.compress')}
    command="ribbon.layout.compress"
    hint={t('ribbon.hints.compress')}
    disabled={d}
    onclick={() => openDialog('compress')}
    testId="home-compress"
  />
  <RibbonButton
    icon={FileText}
    label={t('ribbon.home.toWord')}
    command="ribbon.home.toWord"
    hint={t('ribbon.hints.toWord')}
    disabled={d}
    onclick={() => void convertActions.toOffice('docx')}
    testId="home-to-word"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.tabs.edit')} icon={SquarePen}>
  <RibbonButton
    icon={SquarePen}
    label={t('ribbon.tabs.edit')}
    command="ribbon.tabs.edit"
    hint={t('ribbon.hints.edit')}
    onclick={openEditTab}
    testId="home-edit"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.markup')} icon={Highlighter}>
  <RibbonButton
    icon={Highlighter}
    label={t('ribbon.home.highlight')}
    command="ribbon.home.highlight"
    hint={t('ribbon.hints.highlight')}
    disabled={d}
    active={tool === 'highlight'}
    onclick={() => toggle('highlight')}
    testId="home-highlight"
  />
  <RibbonButton
    icon={StickyNote}
    label={t('ribbon.home.comment')}
    command="ribbon.home.comment"
    hint={t('ribbon.hints.comment')}
    disabled={d}
    active={tool === 'note'}
    onclick={() => toggle('note')}
    testId="home-note"
  />
  <RibbonButton
    icon={PenLine}
    label={t('ribbon.home.pen')}
    command="ribbon.home.pen"
    hint={t('ribbon.hints.pen')}
    disabled={d}
    active={tool === 'ink'}
    onclick={() => toggle('ink')}
    testId="home-pen"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.fillSign')} icon={Signature}>
  <RibbonButton
    icon={FormInput}
    label={t('ribbon.home.fill')}
    command="ribbon.home.fill"
    hint={t('ribbon.hints.fill')}
    disabled={d}
    active={tool === 'textbox'}
    onclick={() => void fill()}
    testId="home-fill"
  />
  <RibbonButton
    icon={Signature}
    label={t('ribbon.home.sign')}
    command="ribbon.home.sign"
    hint={t('ribbon.hints.sign')}
    disabled={d}
    onclick={() => openDialog('quickSign')}
    testId="home-quicksign"
  />
</RibbonGroup>
