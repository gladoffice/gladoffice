<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { t } from '@/web-svelte/reactive';
  import {
    BadgeCheck,
    BrushCleaning,
    Eraser,
    FileKey2,
    KeyRound,
    Lock,
    LockOpen,
    ShieldCheck,
    SquareDashed,
    TextSelect,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { viewStore, type Tool } from '@/app/stores/viewStore';
  import { protectActions } from '@/app/protect/protectActions';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { isSigned } from '@/app/document/saveDocument';

  const document = documentStore;
  const view = viewStore;
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const tool = $derived(view.current.tool);
  const openDialog = uiStore.getState().openDialog;
  const d = $derived(!doc);
  const encrypted = $derived.by(() => {
    void revision;
    try {
      return !!doc && isEncrypted(doc);
    } catch {
      return false;
    }
  });
  const removeMetadata = async () => {
    // the full rewrite breaks a signature, so a signed PDF asks first
    if (doc && isSigned(doc)) return openDialog('removeMetadata');
    if (await protectActions.removeMetadata())
      showToast(t('protect.metadataRemoved'), 'success');
  };
</script>

{#snippet toolBtn(
  id: Tool,
  icon: typeof Lock,
  label: string,
  testId: string,
  hint?: string,
  disabled = d,
)}
  <RibbonButton
    {icon}
    {label}
    {disabled}
    active={tool === id}
    onclick={() => viewStore.getState().setTool(tool === id ? 'hand' : id)}
    {testId}
    command={`tool.${id}`}
    {hint}
  />
{/snippet}
<RibbonGroup label={t('ribbon.groups.security')}>
  <RibbonButton
    icon={Lock}
    label={t('ribbon.protect.password')}
    command="ribbon.protect.password"
    disabled={d || encrypted}
    onclick={() => openDialog('protect')}
    testId="protect-password"
    hint={encrypted ? t('protect.alreadyEncrypted') : undefined}
  />
  <RibbonButton
    icon={LockOpen}
    label={t('ribbon.protect.removeSecurity')}
    command="ribbon.protect.removeSecurity"
    disabled={d || !encrypted}
    onclick={() => openDialog('removeSecurity')}
    testId="protect-remove-security"
  />
  <RibbonButton
    icon={Eraser}
    label={t('ribbon.protect.removeMetadata')}
    command="ribbon.protect.removeMetadata"
    disabled={d}
    onclick={() => void removeMetadata()}
    testId="protect-remove-metadata"
  />
  <RibbonButton
    icon={BrushCleaning}
    label={t('ribbon.protect.hiddenData')}
    command="ribbon.protect.hiddenData"
    disabled={d || encrypted}
    onclick={() => openDialog('hiddenData')}
    testId="protect-hidden-data"
    hint={encrypted ? t('protect.alreadyEncrypted') : undefined}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.signatures')}>
  {@render toolBtn(
    'sign',
    FileKey2,
    t('ribbon.protect.sign'),
    'protect-sign',
    t(encrypted ? 'protect.alreadyEncrypted' : 'protect.signHint'),
    d || encrypted,
  )}
  <RibbonButton
    icon={BadgeCheck}
    label={t('ribbon.protect.certify')}
    command="ribbon.protect.certify"
    disabled={d || encrypted}
    onclick={() =>
      openDialog('sign', { pageIndex: viewStore.getState().currentPage, certify: true })}
    testId="protect-certify"
    hint={t(encrypted ? 'protect.alreadyEncrypted' : 'protect.certifyHint')}
  />
  <RibbonButton
    icon={ShieldCheck}
    label={t('ribbon.protect.validate')}
    command="ribbon.protect.validate"
    disabled={d}
    onclick={() => viewStore.getState().setLeftPanel('signatures')}
    testId="protect-validate"
  />
  <RibbonButton
    icon={ShieldCheck}
    label={t('signatures.trustStore')}
    command="ribbon.signatures.trustStore"
    onclick={() => openDialog('trust')}
    testId="protect-trust"
  />
  <RibbonButton
    icon={KeyRound}
    label={t('ribbon.protect.digitalId')}
    command="ribbon.protect.digitalId"
    onclick={() => openDialog('createId')}
    testId="protect-create-id"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.redaction')}>
  {@render toolBtn(
    'redact-text',
    TextSelect,
    t('ribbon.protect.redactText'),
    'protect-redact-text',
    t('protect.redactTextHint'),
  )}
  {@render toolBtn(
    'redact-area',
    SquareDashed,
    t('ribbon.protect.redactArea'),
    'protect-redact-area',
    t('protect.redactAreaHint'),
  )}
  <RibbonButton
    icon={Eraser}
    label={t('ribbon.protect.applyRedactions')}
    command="ribbon.protect.applyRedactions"
    disabled={d}
    onclick={() => openDialog('applyRedactions')}
    testId="protect-apply-redactions"
  />
</RibbonGroup>
