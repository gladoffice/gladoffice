<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import {
    Bookmark,
    Crop,
    Droplets,
    FileOutput,
    Hash,
    Heading,
    Link,
    Minimize2,
    PaintBucket,
    Paperclip,
    Plus,
    Replace,
    RotateCw,
    Scissors,
    Trash2,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonMenuButton from '../RibbonMenuButton.svelte';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useUiStore } from '@/app/stores/uiStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import { allPages, pageActions, targetPages } from '@/app/document/pageActions';

  const document = watch(useDocumentStore);
  const ui = watch(useUiStore);
  const view = watch(useViewStore);
  const hasDoc = $derived(document.current.doc !== null);
  const pageCount = $derived(document.current.pages.length);
  const openDialog = useUiStore.getState().openDialog;
  const leftPanel = $derived(view.current.leftPanel);
  const setLeftPanel = useViewStore.getState().setLeftPanel;
  const tool = $derived(view.current.tool);
  const setTool = useViewStore.getState().setTool;
  const doc = $derived(document.current.doc);
  const busy = $derived(ui.current.busy !== null);
  const permissions = $derived(doc && !doc.isDisposed ? readPermissions(doc) : null);
  const owner = $derived(!!doc && !doc.isDisposed && isOwnerUnlocked(doc));
  const canModify = $derived(!!permissions && (owner || permissions.modify) && !busy);
  const canCopy = $derived(!!permissions && (owner || permissions.copy) && !busy);
  const d = $derived(!hasDoc);
</script>

<RibbonGroup label={t('ribbon.groups.pages')}>
  <RibbonButton
    icon={Plus}
    label={t('ribbon.layout.insert')}
    disabled={d}
    onclick={() => openDialog('insertPages')}
    testId="layout-insert"
  />
  <RibbonButton
    icon={Trash2}
    label={t('ribbon.layout.delete')}
    disabled={d || pageCount <= 1}
    onclick={() => openDialog('deletePages')}
    testId="layout-delete"
  />
  <RibbonButton
    icon={FileOutput}
    label={t('ribbon.layout.extract')}
    disabled={d}
    onclick={() => openDialog('extractPages')}
  />
  <RibbonButton
    icon={Replace}
    label={t('ribbon.layout.replace')}
    disabled={d}
    onclick={() => openDialog('replacePages')}
  />
  <RibbonMenuButton
    icon={RotateCw}
    label={t('ribbon.layout.rotate')}
    disabled={d}
    testId="layout-rotate"
    entries={[
      {
        label: t('layout.menu.rotateRight'),
        onSelect: () => void pageActions.rotate(targetPages(), 1),
        testId: 'rotate-right',
      },
      {
        label: t('layout.menu.rotateLeft'),
        onSelect: () => void pageActions.rotate(targetPages(), -1),
      },
      {
        label: t('layout.menu.rotate180'),
        onSelect: () => void pageActions.rotate(targetPages(), 2),
      },
      'separator',
      {
        label: t('layout.menu.rotateAllRight'),
        onSelect: () => void pageActions.rotate(allPages(), 1),
      },
      {
        label: t('layout.menu.rotateAllLeft'),
        onSelect: () => void pageActions.rotate(allPages(), -1),
      },
    ]}
  />
  <RibbonButton
    icon={Crop}
    label={t('ribbon.layout.crop')}
    disabled={d}
    active={tool === 'crop'}
    onclick={() => openDialog('crop')}
  />
  <RibbonButton
    icon={Scissors}
    label={t('ribbon.layout.split')}
    disabled={d || pageCount <= 1}
    onclick={() => openDialog('split')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.pages')}>
  <RibbonButton
    icon={RotateCw}
    label={t('ribbon.layout.reverse')}
    disabled={!canModify || pageCount < 2}
    onclick={() => void pageActions.reverse()}
    testId="layout-reverse"
  />
  <RibbonButton
    icon={Crop}
    label={t('ribbon.layout.pageSize')}
    disabled={!canModify}
    onclick={() => openDialog('pageSize')}
    testId="layout-page-size"
  />
  <RibbonButton
    icon={FileOutput}
    label={t('ribbon.layout.nup')}
    disabled={!canCopy}
    onclick={() => openDialog('nup')}
    testId="layout-nup"
  />
  <RibbonButton
    icon={Scissors}
    label={t('ribbon.layout.splitGrid')}
    disabled={!canCopy}
    onclick={() => openDialog('splitGrid')}
    testId="layout-split-grid"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.decorate')}>
  <RibbonButton
    icon={Heading}
    label={t('ribbon.layout.headerFooter')}
    disabled={d}
    onclick={() => openDialog('headerFooter')}
  />
  <RibbonButton
    icon={Hash}
    label={t('bates.title')}
    disabled={d}
    onclick={() => openDialog('bates')}
    testId="layout-bates"
  />
  <RibbonButton
    icon={Hash}
    label={t('ribbon.layout.pageNumbers')}
    disabled={d}
    onclick={() => openDialog('pageNumbers')}
  />
  <RibbonButton
    icon={Droplets}
    label={t('ribbon.layout.watermark')}
    disabled={d}
    onclick={() => openDialog('watermark')}
  />
  <RibbonButton
    icon={PaintBucket}
    label={t('ribbon.layout.background')}
    disabled={d}
    onclick={() => openDialog('background')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.navigation')}>
  <RibbonButton
    icon={Bookmark}
    label={t('ribbon.layout.bookmarks')}
    disabled={d}
    active={leftPanel === 'bookmarks'}
    onclick={() => setLeftPanel('bookmarks')}
  />
  <RibbonButton
    icon={Link}
    label={t('ribbon.layout.links')}
    hint={t('layout.linkHint')}
    disabled={d}
    active={tool === 'link'}
    onclick={() => setTool(tool === 'link' ? 'hand' : 'link')}
  />
  <RibbonButton
    icon={Paperclip}
    label={t('ribbon.layout.attachments')}
    disabled={d}
    active={leftPanel === 'attachments'}
    onclick={() => setLeftPanel('attachments')}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.optimize')}>
  <RibbonButton
    icon={Minimize2}
    label={t('ribbon.layout.compress')}
    disabled={d}
    onclick={() => openDialog('compress')}
  />
</RibbonGroup>
