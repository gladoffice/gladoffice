<script lang="ts">
  import { t } from '@artboard/editor'

  const LINK = 'font-medium text-ink-600 hover:text-brand-600'
</script>

<footer class="mt-20 border-t border-ink-100 py-10 text-center text-sm text-ink-400">
  <p>
    Artboard — {t('free & open-source design editor')} ·
    <a class={LINK} href="https://github.com/artboard/artboard" target="_blank" rel="noreferrer"
      >GitHub</a
    >
    ·
    <a class={LINK} href="https://www.npmjs.com/package/artboard" target="_blank" rel="noreferrer"
      >npm</a
    >
    · {t('Apache-2.0 License')}
  </p>
  <p class="mt-1.5 text-xs">{t('No account. No cloud. Your designs stay on your device.')}</p>
</footer>
