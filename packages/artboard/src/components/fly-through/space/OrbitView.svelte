<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import {
    BufferGeometry,
    CanvasTexture,
    Color,
    DoubleSide,
    EdgesGeometry,
    Group,
    Line,
    LineBasicMaterial,
    LineSegments,
    MathUtils,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    type PerspectiveCamera,
    PlaneGeometry,
    Raycaster,
    type Scene,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    TextureLoader,
    Vector2,
    Vector3,
  } from 'three'
  import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
  import { SceneView, type GizmoMode, type OnTransform } from '@gladoffice/scene3d-core/view'
  import { t } from '../../../i18n'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { flyThroughStops, type FlyThroughTarget } from '../../../fly-through/edit'
  import { slideFace } from '../../../fly-through/slide-faces'
  import { BODY_MAPS } from '../../../fly-through/space/bodies/maps'
  import { objectPoses } from '../../../fly-through/space/motion'
  import { pathLengths, spaceCameraAt } from '../../../fly-through/space/path'
  import { spaceShot } from '../../../fly-through/space/planes'
  import { SPACE_FOV, type ResolvedStop } from '../../../fly-through/space/resolve'
  import { spaceGl, type SpaceGl } from '../../../fly-through/space/webgl'
  import { flyThroughTrack, type TrackStop } from '../../../fly-through/track'
  import { focalPx, placeMatrix, viewMatrix } from '../../../fly-through/view'
  import { editor } from '../../../store/editorStore.svelte'
  import type { ArtboardDocument, Page } from '../../../types'
  import type { SpaceFlyThrough } from '../../../types-fly-through'
  import type { SpacePose, SpaceView, Vec3 } from '../../../types-fly-through-space'
  import { host } from '../../host.svelte'
  import Segmented from '../../ui/Segmented.svelte'
  import { currentStop, flyThroughFrame, flyThroughView } from '../state.svelte'
  import {
    boardSize,
    cameraUp,
    commitOrbitPose,
    commitOrbitView,
    fitOrbit,
    placeOrbitCamera,
    placeOrbitPose,
    poseFromTransform,
    viewFromTransform,
    type OrbitPoseSelection,
    type OrbitSelection,
  } from './orbit'

  /** The space's editor view (docs/spec/fly-through.md, 9.6). Its world shares the show renderer. */
  let {
    flyThrough,
    target,
    hidden,
  }: { flyThrough: SpaceFlyThrough; target: FlyThroughTarget; hidden: boolean } = $props()

  const modes = [
    { mode: 'move', key: 'W', label: 'Move|3D space gizmo' },
    { mode: 'rotate', key: 'E', label: 'Turn|3D space gizmo' },
    { mode: 'scale', key: 'R', label: 'Resize|3D space gizmo' },
  ] as const
  const options = $derived(
    modes.map(({ mode: value, key, label }) => ({
      value,
      label: t(label),
      title: `${t(label)} (${key})`,
    })),
  )

  const doc = $derived(editor.doc)
  const track = $derived(
    flyThroughTrack(flyThrough, flyThroughStops(doc, target), flyThroughFrame(doc)),
  )
  const index = $derived(currentStop(doc, editor.page.id).index)
  const world = $derived({
    doc,
    flyThrough,
    track,
    index,
    theme: host.theme,
    label: t('Orbit view|3D space'),
  })
  type World = typeof world

  let surface: HTMLDivElement
  let mode = $state<GizmoMode>('move')
  let selection = $state.raw<OrbitSelection | null>(null)
  const activeMode = $derived(selection?.kind === 'camera' && mode === 'scale' ? 'move' : mode)
  let unavailable = $state(false)
  let sync = $state.raw<(next: World, selected: OrbitSelection | null, mode: GizmoMode) => void>()

  $effect(() => {
    const update = sync
    const next = world
    const tool = activeMode
    const selected = selection
    untrack(() => update?.(next, selected, tool))
  })

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !selection) return
    // Undo and redo reach the editor, so a gizmo drag can be taken back from the orbit view.
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(letterKey(e))) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      selection = null
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const tool = modes.find(({ key }) => key === letterKey(e).toUpperCase())
    if (tool && !(selection?.kind === 'camera' && tool.mode === 'scale')) {
      e.preventDefault()
      mode = tool.mode
    }
  }

  onMount(() => {
    // The stop view and the panel still work without WebGL 2.
    if (!window.WebGL2RenderingContext) {
      unavailable = true
      return
    }
    const root = new Group()
    const hooks: { transform?: OnTransform } = {}
    let viewer: SceneView
    try {
      viewer = new SceneView(root, {
        keys: false,
        lights: 'scene',
        onTransform: (...args) => hooks.transform?.(...args),
      })
    } catch {
      unavailable = true
      return
    }
    // SceneView puts the supplied root directly in the scene it renders.
    const scene = root.parent as Scene
    const camera = viewer.currentCamera() as PerspectiveCamera
    camera.fov = SPACE_FOV
    camera.near = 1
    // Supply the orbit camera so the view's gizmo uses it and its own orbit stays disabled.
    viewer.setCamera(camera)
    const focus = new Vector3()
    const objects = new Group()
    root.add(objects)
    const first = world
    const el = surface
    let live = true
    let dispose: (() => void) | undefined
    void (async () => {
      // Install the gizmo first: it handles pointermove before OrbitControls on the document.
      await viewer.gizmo('move')
      if (!live) return viewer.dispose()
      const gl = await spaceGl(el, first.flyThrough, first.track, first.track, {
        pixelRatio: Math.min(2, window.devicePixelRatio || 1),
        light: false,
        maps: BODY_MAPS,
        view: {
          scene,
          camera,
          target: focus,
          objects,
          renderer: viewer.renderer,
          render: () => viewer.setCamera(camera),
        },
      })
      if (!live) {
        gl.dispose()
        viewer.dispose()
        return
      }
      dispose = mount(gl, viewer, scene, camera, focus, objects, first, hooks)
    })().catch(() => {
      viewer.dispose()
      if (live) unavailable = true
    })
    return () => {
      live = false
      dispose?.()
    }
  })

  type Board = {
    root: Group
    face: Mesh<PlaneGeometry, MeshBasicMaterial>
    outline: LineSegments
    badge: Sprite
    source: Page | Page['elements'] | undefined
    number: number
  }

  function mount(
    gl: SpaceGl,
    viewer: SceneView,
    scene: Scene,
    camera: PerspectiveCamera,
    focus: Vector3,
    objects: Group,
    first: World,
    hooks: { transform?: OnTransform },
  ): () => void {
    const el = surface
    const { canvas } = gl
    canvas.style.pointerEvents = 'auto'
    canvas.removeAttribute('aria-hidden')
    canvas.tabIndex = 0

    const boards = new Map<string, Board>()
    const boardGroup = new Group()
    const pathMaterial = new LineBasicMaterial({ fog: false, toneMapped: false })
    const outlineMaterial = new LineBasicMaterial({ fog: false, toneMapped: false })
    const selectedMaterial = new LineBasicMaterial({ fog: false, toneMapped: false })
    const path = new Line(new BufferGeometry(), pathMaterial)
    const cameras = new LineSegments(new BufferGeometry(), pathMaterial)
    const pivot = new Object3D()
    const pivotId = 'orbit-gizmo'
    pivot.userData.gd = { id: pivotId }
    viewer.root.add(boardGroup, path, cameras, pivot)
    const background = new Color()
    scene.background = background

    const textures = new TextureLoader()
    const ray = new Raycaster()
    const ndc = new Vector2()
    const marker = new Vector3()
    let size = boardSize(first.track)
    let plane = new PlaneGeometry(size.width, size.height)
    let edges = new EdgesGeometry(plane)
    let stops: ResolvedStop[] = []
    let current = first
    let applied: World | undefined
    let style = getComputedStyle(el)
    let pending = Promise.resolve()
    let active = true
    let frame = 0
    let framed = false

    let attached:
      | { selected: OrbitPoseSelection; stop: TrackStop; pose: SpacePose }
      | { stop: TrackStop; view: Required<SpaceView>; up: Vec3 }
      | undefined
    let drag: typeof attached
    let draft: SpacePose | undefined
    let draftView: { index: number; view: Required<SpaceView> } | undefined
    const modelMatrix = new Matrix4()

    function render() {
      if (!active || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const { clientWidth: width, clientHeight: height } = canvas
        if (!width || !height) {
          el.removeAttribute('data-orbit-camera')
          return
        }
        const object =
          drag && 'pose' in drag && drag.selected.kind === 'object' && draft
            ? { id: drag.selected.id, matrix: modelMatrix.fromArray(placeMatrix(draft)) }
            : undefined
        gl.draw(current.index, { still: true, object })
        const eye =
          draftView?.index === current.index ? draftView.view.eye : stops[current.index]?.view.eye
        if (eye && marker.set(...eye).applyMatrix4(camera.matrixWorldInverse).z < 0) {
          marker.applyMatrix4(camera.projectionMatrix)
          const x = ((marker.x + 1) * width) / 2
          const y = ((1 - marker.y) * height) / 2
          if (x >= 0 && x < width && y >= 0 && y < height) {
            el.setAttribute('data-orbit-camera', `${Math.floor(x)} ${Math.floor(y)}`)
            return
          }
        }
        el.removeAttribute('data-orbit-camera')
      })
    }

    hooks.transform = (_id, value, done) => {
      if (!done) {
        drag ??= attached
        controls.enabled = false
        pointer = undefined
      } else controls.enabled = true
      if (!drag) return
      const { stop } = drag
      if ('view' in drag) {
        const view = viewFromTransform(value, drag.view, drag.up, pivot.rotation.order)
        if (done) commitOrbitView(editor, target, stop.id, view)
        else {
          draftView = { index: stop.index, view }
          syncCameras(draftView)
        }
      } else if (!done) {
        draft = poseFromTransform(value, drag.pose.scale ?? 1)
        const board = drag.selected.kind === 'board' ? boards.get(drag.selected.id) : undefined
        if (board) placeOrbitPose(board.root, draft)
      } else if (draft) commitOrbitPose(editor, target, drag.selected, stop, draft)
      if (done) {
        drag = undefined
        draft = undefined
        draftView = undefined
      }
      render()
    }

    const controls = new OrbitControls(camera, canvas)
    controls.target = focus
    controls.minDistance = 20
    controls.addEventListener('change', render)

    function resize() {
      const { clientWidth: width, clientHeight: height } = el
      if (!width || !height) return
      camera.aspect = width / height
      if (!framed && applied) {
        const view = fitOrbit(
          stops.map(({ board }) => board),
          current.track,
          camera.aspect,
        )
        camera.position.set(...view.eye)
        focus.set(...view.target)
        const distance = camera.position.distanceTo(focus)
        controls.maxDistance = Math.max(200_000, 8 * distance)
        camera.far = Math.max(4_000_000, 2 * controls.maxDistance)
        controls.update()
        framed = true
        flyThroughView.readOrbitCamera = () => ({
          eye: camera.position.toArray(),
          target: focus.toArray(),
          fov: camera.fov,
        })
      }
      camera.updateProjectionMatrix()
      render()
    }

    function badge(board: Board) {
      const map = board.badge.material.map!
      const image = map.image as HTMLCanvasElement
      const ctx = image.getContext('2d')!
      ctx.clearRect(0, 0, 64, 64)
      ctx.fillStyle = style.getPropertyValue('--color-surface').trim()
      ctx.strokeStyle = style.getPropertyValue('--color-ink-600').trim()
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(32, 32, 29, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = style.getPropertyValue('--color-ink-950').trim()
      ctx.font = `600 30px ${style.fontFamily}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(board.number), 32, 33, 49)
      map.needsUpdate = true
    }

    function addBoard(id: string, number: number): Board {
      const root = new Group()
      const material = new MeshBasicMaterial({
        side: DoubleSide,
        toneMapped: false,
        transparent: true,
        alphaTest: 0.01,
        visible: false,
      })
      const face = new Mesh(plane, material)
      face.name = id
      const outline = new LineSegments(edges, outlineMaterial)
      const image = el.ownerDocument.createElement('canvas')
      image.width = image.height = 64
      const map = new CanvasTexture(image)
      map.colorSpace = SRGBColorSpace
      const label = new Sprite(
        new SpriteMaterial({ map, depthWrite: false, toneMapped: false, fog: false }),
      )
      label.position.set(-size.width / 2, size.height / 2 + 120, 0)
      label.scale.setScalar(200)
      root.add(face, outline, label)
      boardGroup.add(root)
      const board = { root, face, outline, badge: label, source: undefined, number }
      boards.set(id, board)
      badge(board)
      return board
    }

    function removeBoard(id: string, board: Board) {
      boardGroup.remove(board.root)
      board.face.material.map?.dispose()
      board.face.material.dispose()
      board.badge.material.map?.dispose()
      board.badge.material.dispose()
      boards.delete(id)
    }

    function picture(
      board: Board,
      id: string,
      doc: ArtboardDocument,
      page: Page | undefined,
      site: Page | undefined,
    ) {
      const source = site?.elements ?? page
      if (source === board.source) return
      board.source = source
      const material = board.face.material
      material.map?.dispose()
      material.map = null
      material.visible = false
      if (!page && !site) return
      // A section shows the part of the page in the viewport at its top.
      const section = site?.elements.find((e) => e.id === id)
      const from = section?.y ?? 0
      const faceDoc =
        site && section
          ? {
              ...doc,
              pages: [
                {
                  ...site,
                  id,
                  height: doc.height,
                  elements: site.elements
                    .filter((el) => el.y < from + doc.height && el.y + el.height > from)
                    .map((el) => ({ ...el, y: el.y - from })),
                },
              ],
            }
          : doc
      const stillCurrent = () => boards.get(id) === board && board.source === source
      void slideFace(faceDoc, id).then((url) => {
        if (!url || !stillCurrent()) return
        textures.load(url, (texture) => {
          if (!stillCurrent()) return texture.dispose()
          texture.colorSpace = SRGBColorSpace
          material.map = texture
          material.visible = true
          material.needsUpdate = true
          render()
        })
      })
    }

    function syncBoards(next: World) {
      const nextSize = boardSize(next.track)
      if (nextSize.width !== size.width || nextSize.height !== size.height) {
        for (const [id, board] of boards) removeBoard(id, board)
        plane.dispose()
        edges.dispose()
        size = nextSize
        plane = new PlaneGeometry(size.width, size.height)
        edges = new EdgesGeometry(plane)
      }
      const ids = new Set(next.track.stops.map(({ id }) => id))
      for (const [id, board] of boards) if (!ids.has(id)) removeBoard(id, board)
      const pages = new Map(next.doc.pages.map((page, i) => [page.id, { page, number: i + 1 }]))
      const site = target.page === undefined ? undefined : pages.get(target.page)?.page
      next.track.stops.forEach(({ id }, i) => {
        // a camera stop has no board, only its camera's marker (fly-through.md, 11.2)
        if (stops[i]!.camera) {
          const own = boards.get(id)
          if (own) removeBoard(id, own)
          return
        }
        const page = pages.get(id)
        const number = page?.number ?? i + 1
        const board = boards.get(id) ?? addBoard(id, number)
        if (board.number !== number) {
          board.number = number
          badge(board)
        }
        placeOrbitPose(board.root, stops[i]!.board)
        picture(board, id, next.doc, page?.page, site)
      })
    }

    function syncPath() {
      const lengths = pathLengths(stops)
      const eyes: Vector3[] = []
      for (let sample = 0; sample <= (stops.length - 1) * 12; sample++) {
        eyes.push(new Vector3(...spaceCameraAt(stops, lengths, sample / 12).eye))
      }
      path.geometry.dispose()
      path.geometry = new BufferGeometry().setFromPoints(eyes)
      syncCameras()
    }

    function syncCameras(override?: typeof draftView) {
      const points: Vector3[] = []
      const depth = 320
      for (const [index, stop] of stops.entries()) {
        const isDraft = override?.index === index
        const view = isDraft ? override.view : stop.view
        const up = isDraft
          ? cameraUp(current.flyThrough.stops?.[current.track.stops[index]!.id], stop)
          : stop.up
        const toWorld = new Matrix4()
          .fromArray(viewMatrix(view.eye, view.target, up, view.roll))
          .invert()
        const y = depth * Math.tan(MathUtils.degToRad(view.fov / 2))
        const x = (y * size.width) / size.height
        const corners = [
          new Vector3(-x, -y, -depth),
          new Vector3(x, -y, -depth),
          new Vector3(x, y, -depth),
          new Vector3(-x, y, -depth),
        ].map((point) => point.applyMatrix4(toWorld))
        const eye = new Vector3(...view.eye)
        corners.forEach((point, i) => points.push(eye, point, point, corners[(i + 1) % 4]!))
      }
      cameras.geometry.dispose()
      cameras.geometry = new BufferGeometry().setFromPoints(points)
    }

    function pick(e: PointerEvent) {
      const box = canvas.getBoundingClientRect()
      ndc.set(
        (2 * (e.clientX - box.left)) / box.width - 1,
        1 - (2 * (e.clientY - box.top)) / box.height,
      )
      ray.setFromCamera(ndc, camera)
      ray.params.Line.threshold =
        (6 * camera.position.distanceTo(focus)) / focalPx(box.height, camera.fov)
      const hit = ray
        .intersectObjects(
          [...Array.from(boards.values(), ({ face }) => face), ...objects.children, cameras],
          true,
        )
        .find(({ object }) => object.type !== 'Sprite')
      if (!hit) {
        selection = null
        return
      }
      const { object } = hit
      if (object === cameras || object.parent?.parent === boardGroup) {
        const kind = object === cameras ? 'camera' : 'board'
        // Each frustum contributes 16 vertices to the camera's line segments.
        const id =
          kind === 'camera' ? current.track.stops[Math.floor(hit.index! / 16)]!.id : object.name
        // Use the ribbon's navigation for both slides and website sections.
        el.closest('.artboard-root')
          ?.querySelector<HTMLButtonElement>(`[data-fly-through-marker="${CSS.escape(id)}"]`)
          ?.click()
        selection = { kind, id }
      } else {
        let root = object
        while (root.parent && root.parent !== objects) root = root.parent
        selection = { kind: 'object', id: root.name }
      }
    }

    let pointer: { id: number; x: number; y: number } | undefined
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.focus({ preventScroll: true })
        pointer =
          e.isPrimary && e.button === 0 && !e.shiftKey && !drag
            ? { id: e.pointerId, x: e.clientX, y: e.clientY }
            : undefined
      },
      options,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (pointer && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 4)
          pointer = undefined
      },
      options,
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (pointer?.id === e.pointerId) pick(e)
        pointer = undefined
      },
      options,
    )
    canvas.addEventListener('pointercancel', () => (pointer = undefined), options)
    // OrbitControls handles the wheel on the canvas before it reaches this surface.
    el.addEventListener('wheel', (e) => e.stopPropagation(), options)
    el.addEventListener('keydown', keydown, options)
    el.addEventListener('keyup', (e) => e.stopPropagation(), options)
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    sync = (next, selected, tool) => {
      current = next
      canvas.setAttribute('aria-label', next.label)
      if (next.theme !== applied?.theme) {
        style = getComputedStyle(el)
        background.setStyle(style.getPropertyValue('--ab-canvas').trim())
        pathMaterial.color.setStyle(style.getPropertyValue('--color-brand-600').trim())
        outlineMaterial.color.setStyle(style.getPropertyValue('--color-ink-600').trim())
        selectedMaterial.color.copy(pathMaterial.color)
        for (const board of boards.values()) badge(board)
      }
      if (next.track !== applied?.track) {
        stops = spaceShot(next.track, next.index, next.flyThrough).stops
        syncBoards(next)
        syncPath()
        pending = pending.then(async () => {
          if (!active || current.track !== next.track) return
          await gl.update(next.flyThrough, next.track)
          render()
        })
      }
      applied = next

      const stop = next.track.stops[next.index]
      if (selected && selected.kind !== 'object' && stop)
        selected = { kind: selected.kind, id: stop.id }
      for (const [id, board] of boards) {
        board.outline.material = id === stop?.id ? selectedMaterial : outlineMaterial
      }
      if (drag && !selected) {
        if ('view' in drag) syncCameras()
        else if (drag.selected.kind === 'board') {
          const board = boards.get(drag.selected.id)
          if (board) placeOrbitPose(board.root, drag.pose)
        }
        drag = undefined
        draft = undefined
        draftView = undefined
        controls.enabled = true
      }
      if (!drag) {
        const resolved = stops[next.index]
        attached = undefined
        if (selected?.kind === 'camera') {
          if (stop && resolved) {
            const { view, up } = resolved
            attached = { stop, view, up: cameraUp(next.flyThrough.stops?.[stop.id], resolved) }
            placeOrbitCamera(pivot, view, up)
          }
        } else {
          const object = next.flyThrough.objects?.find(({ id }) => id === selected?.id)
          const pose =
            selected?.kind === 'board'
              ? resolved?.board
              : object && objectPoses(object, next.track)[next.index]
          if (selected && stop && pose) {
            attached = { selected, stop, pose }
            placeOrbitPose(pivot, pose)
          }
        }
        viewer.select(attached ? [pivotId] : [])
        void viewer.gizmo(attached ? tool : null)
      }
      if (!framed) resize()
      else render()
    }

    return () => {
      active = false
      flyThroughView.readOrbitCamera = null
      listeners.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      controls.dispose()
      for (const [id, board] of boards) removeBoard(id, board)
      plane.dispose()
      edges.dispose()
      path.geometry.dispose()
      cameras.geometry.dispose()
      pathMaterial.dispose()
      outlineMaterial.dispose()
      selectedMaterial.dispose()
      canvas.remove()
      // A model that is still loading belongs to the renderer until its update finishes.
      void pending.finally(() => {
        gl.dispose()
        viewer.dispose()
      })
    }
  }
</script>

<div class="orbit-view" data-space-orbit bind:this={surface} {hidden}>
  {#if unavailable}
    <p role="status">{t('Not available on this device')}</p>
  {/if}
  {#if selection}
    <div class="tools" role="group" aria-label={t('Orbit view|3D space')}>
      <Segmented
        options={selection.kind === 'camera'
          ? options.filter(({ value }) => value !== 'scale')
          : options}
        value={activeMode}
        onChange={(value) => (mode = value)}
      />
    </div>
  {/if}
</div>

<style>
  .orbit-view {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--ab-canvas);
  }

  .orbit-view p {
    display: grid;
    height: 100%;
    margin: 0;
    place-items: center;
    color: var(--color-ink-800);
    font-size: 0.8125rem;
  }

  .tools {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    z-index: 1;
  }
</style>
