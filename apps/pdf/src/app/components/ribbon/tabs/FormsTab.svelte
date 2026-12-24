<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { t } from '@/web-svelte/reactive';
  import FormFillControls from '@/web-svelte/FormFillControls.svelte';
  import { uiStore } from '@/app/stores/uiStore';
  import { canFillForms, formStore } from '@/app/forms/formActions';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import {
    Braces,
    CircleDot,
    FileDown,
    FileUp,
    Layers2,
    List,
    RectangleHorizontal,
    RotateCcw,
    Signature,
    SquareCheck,
    SquareChevronDown,
    TextCursorInput,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore, type Tool } from '@/app/stores/viewStore';
  import { formActions } from '@/app/forms/formActions';
  import { hasFormScripts } from '@/engine/forms/scripts';

  const document = documentStore;
  const view = viewStore;
  const hasDoc = $derived(document.current.doc !== null);
  const tool = $derived(view.current.tool);
  const setTool = viewStore.getState().setTool;
  const d = $derived(!hasDoc);
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const scriptsOn = $derived(document.current.formScripts);
  // Re-read when a revision adds or removes fields.
  const scripted = $derived.by(() => {
    if (!doc || revision < 0) return false;
    try {
      return hasFormScripts(doc);
    } catch {
      return false;
    }
  });
  const ui = uiStore;
  const forms = formStore;
  const pageRevisions = $derived(document.current.pageRevisions);
  const loading = $derived(document.current.loading);
  const focusRevision = $derived(forms.current.focusRevision);
  const busy = $derived(![null, 'typing'].includes(ui.current.busy));
  let pending = $state(false);
  const progress = $derived.by(() => {
    void doc;
    void revision;
    void pageRevisions;
    void loading;
    void focusRevision;
    return {
      ...formActions.fillProgress(),
      allowed: canFillForms(),
      canMark: !!doc && !doc.isDisposed && (isOwnerUnlocked(doc) || readPermissions(doc).annotate),
    };
  });
  const run = async (action: () => Promise<unknown>) => {
    if (pending || busy) return;
    const generation = documentStore.getState().sourceGeneration;
    const pressed = window.document.activeElement;
    pending = true;
    try {
      await action();
    } catch {
      if (generation === documentStore.getState().sourceGeneration)
        showToast(t('forms.fill.unavailable'), 'error');
    } finally {
      pending = false;
      // a button disabled while it works loses the focus to the page's body
      await tick();
      if (window.document.activeElement === window.document.body)
        (pressed as HTMLElement | null)?.focus();
    }
  };
</script>

{#snippet btn(id: Tool, icon: typeof List, label: string, testId?: string, hint?: string)}
  <RibbonButton
    {icon}
    {label}
    disabled={d}
    active={tool === id}
    onclick={() => setTool(tool === id ? 'hand' : id)}
    {testId}
    command={`tool.${id}`}
    {hint}
  />
{/snippet}
<RibbonGroup label={t('forms.fill.group')} icon={TextCursorInput}>
<FormFillControls
  {...progress}
  canNavigate={progress.allowed}
  canFinish={progress.allowed}
  canMark={progress.canMark}
  busy={busy || pending}
  labels={{
    group: t('forms.fill.group'),
    previous: t('forms.fill.previous'),
    next: t('forms.fill.next'),
    finish: t('forms.fill.finish'),
    progress: t('forms.fill.progress', progress),
    check: t('forms.fill.check'),
    cross: t('forms.fill.cross'),
  }}
  onPrevious={() => void run(() => formActions.previousField())}
  onNext={() => void run(() => formActions.nextField())}
  onMark={(kind) => void run(() => formActions.chooseStaticMark(kind))}
  onFinish={() =>
    void run(async () => {
      const result = await formActions.finishFilling();
      if (result.status === 'stale') return;
      const message =
        result.status === 'missing'
          ? t('forms.fill.missing', { count: result.missing.length })
          : t(`forms.fill.${result.status}`);
      showToast(message, result.status === 'complete' ? 'success' : 'info');
    })}
/>
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.fields')}>
  {@render btn('field-text', TextCursorInput, t('ribbon.forms.textField'), 'field-text')}
  {@render btn('field-checkbox', SquareCheck, t('ribbon.forms.checkbox'), 'field-checkbox')}
  {@render btn('field-radio', CircleDot, t('ribbon.forms.radio'))}
  {@render btn('field-combo', SquareChevronDown, t('ribbon.forms.combo'))}
  {@render btn('field-list', List, t('ribbon.forms.list'))}
  {@render btn('field-button', RectangleHorizontal, t('ribbon.forms.button'))}
  {@render btn(
    'field-signature',
    Signature,
    t('ribbon.forms.signatureField'),
    'field-signature',
    t('forms.signatureHint'),
  )}
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.formData')}>
  <RibbonButton
    icon={FileUp}
    label={t('ribbon.forms.importData')}
    command="ribbon.forms.importData"
    disabled={d}
    onclick={() => void formActions.importXfdf()}
  />
  <RibbonButton
    icon={FileDown}
    label={t('ribbon.forms.exportData')}
    command="ribbon.forms.exportData"
    disabled={d}
    onclick={() => void formActions.exportXfdf()}
    testId="forms-export"
  />
  <RibbonButton
    icon={RotateCcw}
    label={t('ribbon.forms.reset')}
    command="ribbon.forms.reset"
    disabled={d}
    onclick={() => void formActions.reset()}
  />
  <RibbonButton
    icon={Layers2}
    label={t('ribbon.forms.flatten')}
    command="ribbon.forms.flatten"
    disabled={d}
    onclick={() => void formActions.flatten()}
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.formScripts')}>
  <RibbonButton
    icon={Braces}
    label={t('ribbon.forms.scripts')}
    command="ribbon.forms.scripts"
    disabled={d || !scripted}
    active={scriptsOn}
    onclick={() => formActions.setScriptsEnabled(!scriptsOn)}
    testId="forms-scripts"
    hint={t(scripted ? 'forms.scripts.hint' : 'forms.scripts.none')}
  />
</RibbonGroup>
