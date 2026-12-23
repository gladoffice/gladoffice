<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { whileMounted } from '@gladoffice/ui/while-mounted';
  // Remove metadata on a signed PDF asks first: the full rewrite breaks the signatures
  // (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { t } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { protectActions } from '@/app/protect/protectActions';
  let { onClose }: { onClose: () => void } = $props();
  const done = whileMounted(() => onClose());
  const submit = async () => {
    const ok = await protectActions.removeMetadata();
    if (!ok) return;
    showToast(t('protect.metadataRemoved'), 'success');
    done();
  };
</script>

<Modal
  title={t('ribbon.protect.removeMetadata')}
  description={t('dialogs.removeMetadata.signed')}
  testId="remove-metadata-dialog"
  {onClose}
>
  <div class="gladoffice-dialog-actions">
    <Button onclick={onClose}>{t('common.cancel')}</Button>
    <Button variant="danger" onclick={submit} testId="remove-metadata-submit">
      {t('ribbon.protect.removeMetadata')}
    </Button>
  </div>
</Modal>
