<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import {
    ArrowDownUp,
    Bookmark,
    Crop,
    Droplets,
    FileOutput,
    Files,
    Grid2x2,
    Heading,
    LayoutGrid,
    Link,
    ListOrdered,
    Minimize2,
    PaintBucket,
    Paperclip,
    Plus,
    Replace,
    RotateCw,
    Scaling,
    Scissors,
    Stamp,
    Trash2,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonMenuButton from '../RibbonMenuButton.svelte';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import { pageActions, rotateEntries } from '@/app/document/pageActions';

  const document = documentStore;
  const ui = uiStore;
  const view = viewStore;
  const hasDoc = $derived(document.current.doc !== null);
  const pageCount = $derived(document.current.pages.length);
  const openDialog = uiStore.getState().openDialog;
  const leftPanel = $derived(view.current.leftPanel);
  const setLeftPanel = viewStore.getState().setLeftPanel;
  const tool = $derived(view.current.tool);
  const setTool = viewStore.getState().setTool;
  const doc = $derived(document.current.doc);
  const busy = $derived(ui.current.busy !== null);
  const permissions = $derived(doc && !doc.isDisposed ? readPermissions(doc) : null);
  const owner = $derived(!!doc && !doc.isDisposed && isOwnerUnlocked(doc));
  // running work does not turn off a dialog's button: closing the dialog returns the focus to it
  const canModify = $derived(!!permissions && (owner || permissions.modify));
  const canCopy = $derived(!!permissions && (owner || permissions.copy));
  const d = $derived(!hasDoc);
</script>

<RibbonGroup label={t('ribbon.groups.addRemove')} icon={Plus}>
  <RibbonButton
    icon={Plus}
    label={t('ribbon.layout.insert')}
    command="ribbon.layout.insert"
    hint={t('ribbon.hints.insert')}
    disabled={d}
    onclick={() => openDialog('addFiles', { mode: 'insert' })}
    testId="layout-insert"
  />
  <RibbonButton
    icon={Trash2}
    label={t('ribbon.layout.delete')}
    command="ribbon.layout.delete"
    hint={t('ribbon.hints.delete')}
    disabled={!canModify || pageCount <= 1}
    onclick={() => openDialog('deletePages')}
    testId="layout-delete"
  />
  <RibbonButton
    icon={FileOutput}
    label={t('ribbon.layout.extract')}
    command="ribbon.layout.extract"
    hint={t('ribbon.hints.extract')}
    disabled={!canCopy}
    onclick={() => openDialog('extractPages')}
  />
  <RibbonButton
    icon={Replace}
    label={t('ribbon.layout.replace')}
    command="ribbon.layout.replace"
    hint={t('ribbon.hints.replace')}
    disabled={!canModify}
    onclick={() => openDialog('replacePages')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.adjust')} icon={RotateCw}>
  <RibbonMenuButton
    icon={RotateCw}
    label={t('ribbon.layout.rotate')}
    command="ribbon.layout.rotate"
    hint={t('ribbon.hints.rotate')}
    disabled={d}
    testId="layout-rotate"
    entries={rotateEntries()}
  />
  <RibbonButton
    icon={Crop}
    label={t('ribbon.layout.crop')}
    command="ribbon.layout.crop"
    hint={t('ribbon.hints.crop')}
    disabled={!canModify}
    active={tool === 'crop'}
    onclick={() => openDialog('crop')}
  />
  <RibbonButton
    icon={Scissors}
    label={t('ribbon.layout.split')}
    command="ribbon.layout.split"
    hint={t('ribbon.hints.split')}
    disabled={!canCopy || pageCount <= 1}
    onclick={() => openDialog('split')}
  />
  <RibbonButton
    icon={ArrowDownUp}
    label={t('ribbon.layout.reverse')}
    command="ribbon.layout.reverse"
    hint={t('ribbon.hints.reverse')}
    disabled={!canModify || busy || pageCount < 2}
    onclick={() => void pageActions.reverse()}
    testId="layout-reverse"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.layout')} icon={LayoutGrid}>
  <RibbonButton
    icon={Scaling}
    label={t('ribbon.layout.pageSize')}
    command="ribbon.layout.pageSize"
    hint={t('ribbon.hints.pageSize')}
    disabled={!canModify}
    onclick={() => openDialog('pageSize')}
    testId="layout-page-size"
  />
  <RibbonButton
    icon={LayoutGrid}
    label={t('ribbon.layout.nup')}
    command="ribbon.layout.nup"
    hint={t('ribbon.hints.nup')}
    disabled={!canCopy}
    onclick={() => openDialog('nup')}
    testId="layout-nup"
  />
  <RibbonButton
    icon={Grid2x2}
    label={t('ribbon.layout.splitGrid')}
    command="ribbon.layout.splitGrid"
    hint={t('ribbon.hints.splitGrid')}
    disabled={!canCopy}
    onclick={() => openDialog('splitGrid')}
    testId="layout-split-grid"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.decorate')} icon={Heading}>
  <RibbonButton
    icon={Heading}
    label={t('ribbon.layout.headerFooter')}
    command="ribbon.layout.headerFooter"
    disabled={!canModify}
    onclick={() => openDialog('headerFooter')}
  />
  <RibbonButton
    icon={Stamp}
    label={t('bates.title')}
    command="ribbon.bates.title"
    disabled={!canModify}
    onclick={() => openDialog('bates')}
    testId="layout-bates"
  />
  <RibbonButton
    icon={ListOrdered}
    label={t('ribbon.layout.pageNumbers')}
    command="ribbon.layout.pageNumbers"
    disabled={!canModify}
    onclick={() => openDialog('pageNumbers')}
  />
  <RibbonButton
    icon={Droplets}
    label={t('ribbon.layout.watermark')}
    command="ribbon.layout.watermark"
    disabled={!canModify}
    onclick={() => openDialog('watermark')}
  />
  <RibbonButton
    icon={PaintBucket}
    label={t('ribbon.layout.background')}
    command="ribbon.layout.background"
    disabled={!canModify}
    onclick={() => openDialog('background')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.navigation')} icon={Bookmark}>
  <RibbonButton
    icon={Bookmark}
    label={t('ribbon.layout.bookmarks')}
    command="ribbon.layout.bookmarks"
    disabled={d}
    active={leftPanel === 'bookmarks'}
    onclick={() => setLeftPanel('bookmarks')}
  />
  <RibbonButton
    icon={Link}
    label={t('ribbon.layout.links')}
    command="ribbon.layout.links"
    hint={t('layout.linkHint')}
    testId="layout-links"
    disabled={d}
    active={tool === 'link'}
    onclick={() => setTool(tool === 'link' ? 'hand' : 'link')}
  />
  <RibbonButton
    icon={Paperclip}
    label={t('ribbon.layout.attachments')}
    command="ribbon.layout.attachments"
    disabled={d}
    active={leftPanel === 'attachments'}
    onclick={() => setLeftPanel('attachments')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.optimize')} icon={Minimize2}>
  <RibbonButton
    icon={Minimize2}
    label={t('ribbon.layout.compress')}
    command="ribbon.layout.compress"
    hint={t('ribbon.hints.compress')}
    disabled={d}
    onclick={() => openDialog('compress')}
  />
  <RibbonButton
    icon={Files}
    label={t('ribbon.layout.batch')}
    command="ribbon.layout.batch"
    hint={t('ribbon.hints.batch')}
    onclick={() => openDialog('batch')}
    testId="convert-batch"
  />
</RibbonGroup>
