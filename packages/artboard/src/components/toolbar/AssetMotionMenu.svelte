<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import { svgSamples } from '../../host/capabilities'
  import { t } from '../../i18n'
  import type { GroupElement } from '../../types'
  import { motionOf, motionParts, setAssetMotion, type AssetMotion } from '../../utils/assetMotion'
  import { GHOST_BTN } from './shared'

  /**
   * The ready motions of a placed library drawing (docs/spec/svg-asset-library.md, 10, The
   * Motion menu); nothing for a drawing without any. Its file is fetched when the menu first
   * opens, never on selection.
   */
  let {
    group,
    edit,
  }: {
    group: GroupElement
    /** changes the group in the document, one undo step */
    edit: (change: (group: GroupElement) => void) => void
  } = $props()

  const RIG_MOTIONS: Record<string, string> = {
    idle: 'Idle|character motion',
    walk: 'Walk|character motion',
    run: 'Run|character motion',
    wave: 'Wave|character motion',
    sit: 'Sit|character motion',
    jump: 'Jump|character motion',
    talk: 'Talk|character motion',
  }
  const assetId = $derived(group.assetId ?? '')
  const rig = $derived(group.assetRig?.id)
  const nameOf = (id: string) =>
    rig !== 'parts' && RIG_MOTIONS[id]
      ? t(RIG_MOTIONS[id])
      : (id[0]!.toUpperCase() + id.slice(1)).replaceAll('-', ' ')

  type Source = { id: string; name: string; url: string; motions: string[] }
  const sourceOf = (id: string): Promise<Source | null> =>
    svgSamples().then(
      (samples) => samples.svgLibraryAsset(id),
      () => null,
    )

  // baked at each opening, for the parts as they are then: worked out from `group` they would
  // be baked again at every step of a drag
  let motions = $state.raw<AssetMotion[]>([])
  let status = $state<'loading' | 'ready' | 'failed'>('loading')
  let bake: (() => void) | undefined
  let fetching = false

  async function open(source: Source) {
    if (bake) return bake()
    if (fetching) return
    fetching = true
    status = 'loading'
    try {
      const [{ assetMotions }, samples] = await Promise.all([
        import('../../media/svg-asset-motion'),
        svgSamples(),
      ])
      const { bytes } = await samples.fetchSvgAsset(source)
      const svg = new TextDecoder().decode(bytes)
      bake = () => (motions = assetMotions(svg, motionParts(group)))
      bake()
      status = 'ready'
    } catch {
      status = 'failed'
    }
    fetching = false
  }

  const options = () => [
    { value: '', label: t('None') },
    ...motions.map(({ id }) => ({ value: id, label: nameOf(id) })),
    ...(status === 'ready'
      ? []
      : [
          {
            value: '?',
            label: status === 'failed' ? t('Could not load motions') : t('Loading motions…'),
            disabled: true,
          },
        ]),
  ]

  function pick(id: string) {
    if (id === motionOf(group, motions)) return
    const motion = motions.find((m) => m.id === id)
    edit((g) => setAssetMotion(g, motion))
  }
</script>

{#await sourceOf(assetId) then source}
  {#if source && (rig !== 'parts' || source.motions.length)}
    <div class="motion gladoffice-form" data-asset-motion>
      <MenuSelect
        label={t('Motion')}
        className={GHOST_BTN}
        command="toolbar.context.Motion"
        value={motionOf(group, motions) ?? '?'}
        emptyIsOption
        {options}
        onOpen={() => void open(source)}
        onPick={pick}>{t('Motion')}</MenuSelect
      >
    </div>
  {/if}
{/await}

<style>
  .motion {
    display: flex;
    flex-shrink: 0;
  }
</style>
