// SPDX-License-Identifier: Apache-2.0
/**
 * A video's 3D clip on an exported page is lit as the video's preview and MP4 light it
 * (docs/spec/video.md, 12): core's stage (`openModelClip` on `openStage`) draws the GLB's
 * own lights, else core's neutral rig placed for the camera of each frame, with every mesh
 * casting and receiving the soft shadow. The rig and its placement are core's own code
 * (`@gladoffice/scene3d-core/view/rig`), not a copy.
 */
import {
  PerspectiveCamera,
  Sphere,
  Vector3,
  type Camera,
  type DirectionalLight,
  type Light,
  type Mesh,
  type Object3D,
} from 'three'
import {
  neutralRig,
  placeKeyLight,
  sceneSphere,
  shadowFit,
} from '@gladoffice/scene3d-core/view/rig'

interface ClipLights {
  /** the rig the clip adds to its scene (none when the GLB has lights of its own) */
  rig: Light[]
  /** places the rig's key light and fits the casting lights' shadows for this frame's camera */
  update(camera: Camera): void
}

/** the GLB's own visible lights, as core's stage finds them (a hidden branch is left out) */
function ownLights(root: Object3D): Light[] {
  const out: Light[] = []
  const visit = (node: Object3D) => {
    if (!node.visible) return
    if ((node as Light).isLight) out.push(node as Light)
    for (const child of node.children) visit(child)
  }
  visit(root)
  return out
}

/**
 * Sets up `root` (the clip's model) for drawing as core's stage does, the rig added to
 * `scene` only when there is one (an empty `add()` makes three.js log an error).
 */
export function clipLights(root: Object3D, scene: Object3D): ClipLights {
  root.traverse((o) => {
    if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true
  })
  const own = ownLights(root)
  // a light the 3D editor set to cast shadows (its node's extras, as core's file reader reads them)
  for (const light of own)
    if ((light.userData?.gd as { castShadow?: boolean } | undefined)?.castShadow)
      light.castShadow = true
  const casting = own.filter(
    (l): l is DirectionalLight => !!(l as DirectionalLight).isDirectionalLight && l.castShadow,
  )
  const rig: Light[] = own.length
    ? []
    : neutralRig(new PerspectiveCamera(), new Sphere(new Vector3(), 1))
  if (rig.length) scene.add(...rig)
  return {
    rig,
    update(camera) {
      const sphere = sceneSphere(root)
      if (rig.length) placeKeyLight(rig[1] as DirectionalLight, camera, sphere)
      for (const light of casting) {
        light.updateMatrixWorld(true)
        const fit = shadowFit(light, sphere)
        Object.assign(light.shadow.camera, fit.camera)
        Object.assign(light.shadow, fit.shadow)
        light.shadow.camera.updateProjectionMatrix()
      }
    },
  }
}

/**
 * The model is drawn over the box, or not (before the clock starts): the poster picture or
 * the stand-in of a model without one hides while the model shows.
 */
export function coverPoster(box: HTMLElement, drawn: boolean): void {
  const cover = box.querySelectorAll<HTMLElement>('img, [data-model3d-standin]')
  for (const el of cover) el.style.opacity = drawn ? '0' : ''
}
