<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, lang, watch } from '@/web-svelte/reactive';
  import {
    Combine,
    FileText,
    Hand,
    Highlighter,
    Maximize,
    MousePointer2,
    Search,
    Signature,
    SquarePen,
    StickyNote,
    StretchHorizontal,
    Type,
    ZoomIn,
    ZoomOut,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonStack from '../RibbonStack.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { useViewStore } from '@/app/stores/viewStore';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { enterEditMode, exitEditMode } from '@/app/editor/editorSession';
  import { pageActions } from '@/app/document/pageActions';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import { useUiStore } from '@/app/stores/uiStore';
  import { convertActions } from '@/app/convert/convertActions';
  import ViewControls from '@/web-svelte/ViewControls.svelte';

  const view = watch(useViewStore);
  const document = watch(useDocumentStore);
  const annotation = watch(useAnnotationStore);
  const facing = $derived(view.current.facing);
  const setFacing = useViewStore.getState().setFacing;
  const night = $derived(view.current.night);
  const setNight = useViewStore.getState().setNight;
  const tool = $derived(view.current.tool);
  const setTool = useViewStore.getState().setTool;
  const zoomIn = useViewStore.getState().zoomIn;
  const zoomOut = useViewStore.getState().zoomOut;
  const zoomMode = $derived(view.current.zoomMode);
  const setZoomMode = useViewStore.getState().setZoomMode;
  const setZoom = useViewStore.getState().setZoom;
  const hasDoc = $derived(document.current.doc !== null);
  const editing = $derived(tool === 'edit' || tool === 'addText');
  const setFindOpen = useAnnotationStore.getState().setFindOpen;
  const findOpen = $derived(annotation.current.findOpen);
  const openDialog = useUiStore.getState().openDialog;
</script>

<RibbonGroup label={t('ribbon.groups.tools')}>
  <RibbonButton
    icon={Hand}
    label={t('ribbon.home.hand')}
    active={tool === 'hand'}
    onclick={() => setTool('hand')}
    testId="tool-hand"
  />
  <RibbonButton
    icon={MousePointer2}
    label={t('ribbon.home.select')}
    active={tool === 'select'}
    onclick={() => setTool('select')}
    testId="tool-select"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.zoom')}>
  <RibbonButton
    icon={ZoomIn}
    label={t('ribbon.home.zoomIn')}
    onclick={zoomIn}
    disabled={!hasDoc}
    testId="zoom-in"
  />
  <RibbonButton
    icon={ZoomOut}
    label={t('ribbon.home.zoomOut')}
    onclick={zoomOut}
    disabled={!hasDoc}
    testId="zoom-out"
  />
  <RibbonStack>
    <RibbonButton
      size="small"
      icon={StretchHorizontal}
      label={t('ribbon.home.fitWidth')}
      active={zoomMode === 'fit-width'}
      onclick={() => setZoomMode('fit-width')}
      disabled={!hasDoc}
    />
    <RibbonButton
      size="small"
      icon={Maximize}
      label={t('ribbon.home.fitPage')}
      active={zoomMode === 'fit-page'}
      onclick={() => setZoomMode('fit-page')}
      disabled={!hasDoc}
    />
    <RibbonButton
      size="small"
      icon={Search}
      label={t('ribbon.home.actualSize')}
      onclick={() => setZoom(1)}
      disabled={!hasDoc}
    />
  </RibbonStack>
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.edit')}>
  <RibbonButton
    icon={SquarePen}
    label={t('ribbon.home.edit')}
    hint={t('ribbon.home.editHint')}
    active={editing}
    disabled={!hasDoc}
    onclick={() => (editing ? exitEditMode() : void enterEditMode())}
    testId="home-edit"
  />
  <RibbonButton
    icon={Type}
    label={t('ribbon.home.typeText')}
    active={tool === 'addText'}
    disabled={!hasDoc}
    onclick={() => {
      if (tool === 'addText') setTool('edit');
      else void enterEditMode().then(() => setTool('addText'));
    }}
    testId="home-type-text"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.navigation')}>
  <ViewControls
    {...{
      lang: lang(),
      night,
      facing,
      disabled: !hasDoc,
      onNight: setNight,
      onFacing: setFacing,
    }}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.sign')}>
  <RibbonButton
    icon={Signature}
    label={t('ribbon.home.quickSign')}
    disabled={!hasDoc}
    onclick={() => openDialog('quickSign')}
    testId="home-quicksign"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.create')}>
  <RibbonButton
    icon={Combine}
    label={t('ribbon.home.combine')}
    disabled={!hasDoc}
    onclick={() => void pageActions.combine()}
  />
  <RibbonButton
    icon={FileText}
    label={t('ribbon.home.toWord')}
    disabled={!hasDoc}
    onclick={() => void convertActions.toOffice('docx')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.markup')}>
  <RibbonButton
    icon={Highlighter}
    label={t('ribbon.home.highlight')}
    disabled={!hasDoc}
    active={tool === 'highlight'}
    onclick={() => setTool(tool === 'highlight' ? 'hand' : 'highlight')}
    testId="home-highlight"
  />
  <RibbonButton
    icon={StickyNote}
    label={t('ribbon.home.note')}
    disabled={!hasDoc}
    active={tool === 'note'}
    onclick={() => setTool(tool === 'note' ? 'hand' : 'note')}
    testId="home-note"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.find')}>
  <RibbonButton
    icon={Search}
    label={t('ribbon.home.find')}
    disabled={!hasDoc}
    active={findOpen}
    onclick={() => setFindOpen(!findOpen)}
    testId="home-find"
  />
</RibbonGroup>
