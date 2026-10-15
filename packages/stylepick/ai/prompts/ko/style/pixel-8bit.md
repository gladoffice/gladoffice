---
id: pixel-8bit
dimension: style
name: "8비트 픽셀 아트"
summary: "큼직하게 보이는 픽셀, 스프라이트당 적은 색, 평면적인 배경으로 1980년대 중반 가정용 게임기를 떠올리게 해요."
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
---

## 표현 방법
너비 약 128픽셀의 아주 작은 격자에서 작업하고 최근접 이웃 방식으로 확대해 각 픽셀이 가장자리가 또렷한 정사각형이 되게 하세요. 약 25색의 고정 팔레트에서 스프라이트마다 세 가지 색과 투명을 쓰고 안티앨리어싱이나 디더링 그라데이션은 쓰지 마세요. 배경은 단색이나 단순한 반복 타일로, 대상은 높이 수십 픽셀의 알아보기 쉬운 실루엣으로 만드세요. 생성한 이미지도 같은 방식으로 축소하고 색을 양자화한 뒤 확대하세요.

## 포인트로 활용할 때
큼직한 픽셀 스프라이트 하나나 정사각형 픽셀 타일 한 줄만 가져오세요.

## 피해야 할 것
흐리거나 불균일한 픽셀, 매끄러운 그라데이션, 스프라이트당 네 가지를 넘는 색, 서로 다른 픽셀 크기의 혼용, 고해상도 세부 묘사.

## 이미지 프롬프트 템플릿
`8-bit pixel art of {subject}: very low resolution, chunky square pixels, three colours per sprite from a limited palette, no anti-aliasing, no dithering, flat colour background or simple tiles, readable silhouette. No text, no logos, no faces.`
