// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/render (docs/spec/scene3d.md, Rendering a picture; Phase 2:
 * video export). Loaded on use: a picture and a video's frames share one stage.
 */
export { renderPicture, isHelper, type Picture, type RenderSource } from './picture'
export { renderFrames, type CapturedFrame, type FrameOptions } from './frames'
export {
  MAX_FPS,
  frameSchedule,
  playFrames,
  type FramePlayer,
  type FrameRange,
  type FrameRenderer,
  type FrameSchedule,
  type PlayOptions,
  type RenderedFrame,
} from './schedule'
export {
  MAX_SIZE,
  MIN_SIZE,
  PICTURE_TYPES,
  RenderError,
  canBeTransparent,
  checkRenderOptions,
  checkSize,
  sizeLimit,
  type PictureBackground,
  type PictureFormat,
  type RenderErrorCode,
  type RenderOptions,
} from './options'
