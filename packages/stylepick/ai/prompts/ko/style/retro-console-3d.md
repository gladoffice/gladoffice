---
id: retro-console-3d
dimension: style
name: "1990년대 후반 콘솔 3D"
summary: "떨리는 폴리곤 위에서 뒤틀리는 저해상도 텍스처에 디더링과 원거리 안개를 더한 1990년대 후반 가정용 게임기 스타일."
swatch: ["#5A6470", "#8C8F7A", "#A65E3C", "#2F3D52", "#C9C2A8"]
winsBack: []
finish: [matte]
tier: short
---

## 표현 방법
수백 개 정도의 폴리곤으로 대상을 만들고 한 변 약 64픽셀의 작고 흐리거나 픽셀화된 텍스처를 입혀 면 위에서 휘고 미끄러지게 하세요. 정점은 그리드에서 약간 흔들리게 하고 음영에 규칙적 디더링을 더하며 배경을 회색이나 탁한 파랑으로 삼키는 짙은 원거리 안개를 넣으세요. 약 320×240으로 렌더링한 뒤 확대하세요. 조명은 평평하게 하거나 정점 색에 구워 넣으세요.

## 포인트로 활용할 때
뒤틀린 저해상도 텍스처나 디더링된 안개 배경만 가져오세요.

## 피할 것
선명한 현대적 셰이딩, 고해상도 텍스처, 실시간 반사, 알아볼 수 있는 게임 캐릭터나 콘솔 브랜드, 안티앨리어싱으로 매끈해진 가장자리.

## 이미지 프롬프트 템플릿
`Late-1990s home console 3D render of {subject}: low polygon count, small blurry warped textures, jittery vertices, ordered dithering, thick grey-blue distance fog, low resolution scaled up, flat vertex lighting. No text, no interface, no logos, no game characters, no faces.`
