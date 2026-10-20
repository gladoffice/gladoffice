---
id: gaussian-splat
dimension: style
name: "가우시안 스플래팅"
summary: "3D 가우시안 스플래팅 캡처예요. 중심은 실사 같고, 가장자리는 반투명 색 타원, 떠다니는 조각과 번짐으로 흩어지며 그 너머는 빈 공간이에요."
swatch: ["#101114", "#C9B79C", "#5E7A6A", "#B8C7D9", "#D9708F"]
winsBack: []
finish: [matte]
tier: short
---

## 표현 방법
피사체 중심은 사진에 가까운 캡처처럼 선명하고 정확한 조명으로 렌더링하세요. 가장자리로 갈수록 겹치는 반투명 색 타원으로 분해하고, 카메라가 닿지 않은 부분은 빛을 끌어 그린 붓질처럼 늘이세요. 앞쪽 공중에는 떨어져 나온 조각 몇 개를 띄우고, 땅은 가장자리가 해진 원반처럼 풀어지게 하세요. 촬영 범위 밖에는 어둡고 균일한 빈 공간만 남기세요.

## 포인트로 활용할 때
반투명 타원 조각으로 흩어지는 가장자리 한 곳만 가져오세요.

## 피할 것
서로 떨어진 점, 와이어프레임, 깔끔한 누끼, 글리치 블록, 가장자리까지 고른 선명함.

## 이미지 프롬프트 템플릿
`3D gaussian-splat capture of {subject}: photoreal and sharp in the centre, edges breaking into overlapping translucent coloured elliptical splats, stretched view-dependent smears where coverage is thin, stray floaters hanging in the air, the ground fading into a ragged disc, dark empty void beyond the captured area. No text, no interface, no logos, no people, no faces.`
