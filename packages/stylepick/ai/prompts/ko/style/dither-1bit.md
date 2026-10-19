---
id: dither-1bit
dimension: style
name: "1비트 디더링"
summary: "흑백 픽셀만 사용하고 모든 회색을 규칙적인 패턴이나 오차 확산 점으로 만들어요."
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
---

## 표현 방법
이미지를 너비 약 512 픽셀의 저해상도 흑백으로 줄인 다음 부드럽게 처리하지 않고 확대하세요. 모든 중간 톤을 픽셀 패턴으로 만드세요. 하늘처럼 매끈한 영역에는 규칙적인 교차 해칭 격자를, 유기적인 표면에는 오차 확산 점을 사용하세요. 완전한 검정과 흰색 사이에 구별 가능한 명암 단계를 최소 5개 유지하고, 실루엣이 살아남도록 강한 대비로 주제를 비추세요.

## 포인트로 활용할 때
디더링한 회색 띠 하나만 질감으로 가져오세요.

## 피할 것
회색 픽셀이나 부드럽게 처리한 가장자리, 흐릿한 확대, 유색 틴트, 단색 회색처럼 보일 정도로 미세한 패턴은 피하세요.

## 이미지 프롬프트 템플릿
`{subject} as a 1-bit dithered image: only black and white pixels, mid-tones built from ordered Bayer crosshatch patterns and error-diffusion speckle, crisp square pixels with no anti-aliasing, low resolution, strong contrast. No text, no logos, no faces.`
