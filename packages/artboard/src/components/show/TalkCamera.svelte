<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { clipShapeCss } from '../../animation/clip-shape'
  import { cameraBox, cameraOutline } from '../../talk/camera'
  import type { TalkRecorder } from '../../talk/recorder.svelte'

  /** the camera's picture while a talk is recorded (docs/spec/editors/design-slide-tools.md,
   * Camera picture): where it stands in what it is placed in, seen by the person presenting only */
  let { talk }: { talk: TalkRecorder } = $props()
  const camera = $derived(talk.lost || talk.cameraLost ? undefined : talk.camera)
  // shares of a wide screen: what it is placed in has its own size
  const screen = { width: 1600, height: 900 }
  const box = $derived(camera && cameraBox(camera.look, screen))
  const share = (n: number, of: number) => `${(n / of) * 100}%`
</script>

{#if camera && box}
  <video
    data-talk-camera
    autoplay
    playsinline
    muted
    aria-hidden="true"
    style:clip-path={camera.look.shape && clipShapeCss(cameraOutline(camera.look, box.height))}
    style:left={share(box.x, screen.width)}
    style:top={share(box.y, screen.height)}
    style:width={share(box.width, screen.width)}
    style:aspect-ratio={box.width / box.height}
    {@attach (node) => {
      node.srcObject = camera.stream
    }}
  ></video>
{/if}

<style>
  video {
    position: absolute;
    object-fit: cover;
    border-radius: 0.5rem;
    pointer-events: none;
  }
</style>
