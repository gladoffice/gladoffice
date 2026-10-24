<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
  import type { ImageSource } from '@/engine/pdfium/objects';
  import { t } from '@/web-svelte/reactive';
  import Button from './Button.svelte';
  import { field, input } from './form';

  let { label, value = $bindable() }: { label: string; value: ImageSource | null } = $props();
  let name = $state('');
  async function pick() {
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    name = file.name;
    value = { rgba: decoded.rgba, width: decoded.width, height: decoded.height, jpeg: jpegBytes };
  }
</script>

<label class={field}>
  <span class="mb-1 block">{label}</span>
  <div class="flex gap-2">
    <input
      class={input}
      readonly
      value={value ? `${name} (${value.width}×${value.height})` : ''}
      placeholder={t('dialogs.insert.noFile')}
    />
    <Button onclick={pick}>{t('common.browse')}</Button>
  </div>
</label>
