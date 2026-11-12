// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D 모델',
  editIn3d: 'Edit in 3D editor',
  resetView: '보기 초기화',
  wireframe: '와이어프레임',
  grid: '격자',
  axes: '축',
  size: '크기 {x} × {y} × {z}',
  triangles: '삼각형: {count}',
  vertices: '꼭짓점: {count}',
  missing: '이 파일 밖에 있어 불러오지 못함: {names}',
  errorOutside: '이 모델에는 파일 안에 없는 파일이 필요합니다: {names}',
  errorDecoder: '이 모델에는 포함되지 않은 디코더가 필요합니다: {names}',
  errorUnreadable: '이 모델을 읽을 수 없습니다',
  errorWebgl: '이 브라우저에서는 3D 모델을 표시할 수 없습니다(WebGL을 사용할 수 없음)',
  saveFailed: '이 모델을 이 형식으로 저장할 수 없습니다',
} satisfies Record<keyof typeof en, string>
