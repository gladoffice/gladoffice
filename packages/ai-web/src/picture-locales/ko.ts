// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: '이미지 생성',
  fillTitle: '생성형 채우기',
  prompt: '이미지 설명',
  fillPrompt: '선택 영역에 넣을 내용 설명',
  shape: '모양',
  fromFrame: '프레임 모양',
  landscape: '가로',
  square: '정사각형',
  portrait: '세로',
  model: '모델 ID',
  cost: '생성을 누르면 설명이 사용자의 AI 제공업체인 {provider}에 전송되며, 이미지 요금이 부과됩니다.',
  fillCost:
    '생성을 누르면 설명과 선택 영역 주변의 이미지 부분이 사용자의 AI 제공업체인 {provider}에 전송되며, 이미지 요금이 부과됩니다.',
  generate: '생성',
  cancel: '취소',
  close: '닫기',
  started: 'Generating the picture…',
  working: '이미지 생성 중… {seconds}초. 취소해도 {provider}에서 요금을 청구할 수 있습니다.',
  refused:
    '{provider}에서 콘텐츠 규정에 따라 이 설명을 거부했습니다. 설명을 바꾸고 다시 시도하세요.',
  noPicture:
    '{provider}에서 이미지를 보내지 않았습니다. 설명이 거부되었을 수 있으니 바꾸고 다시 시도하세요.',
  changed: 'AI 설정이 변경되어 아무것도 전송하지 않았습니다. 이 창을 닫고 다시 시도하세요.',
  change: '기존 이미지 변경',
  changePrompt: '변경할 내용 설명',
  changeCost:
    '생성을 누르면 설명과 기존 이미지(자른 상태, 필터와 도형은 제외)가 사용자의 AI 제공업체인 {provider}에 전송되며, 이미지 요금이 부과됩니다.',
  count: '선택할 이미지 수',
  each: '{provider}에서 이미지마다 요금을 청구합니다.',
  choose: '사용할 이미지를 선택하세요. 나머지는 보관되지 않으며, 취소하면 모두 삭제됩니다.',
  option: '이미지 {number}',
  unreadable: '이 이미지를 읽을 수 없어 아무것도 전송하지 않았습니다.',
} satisfies PictureStrings
