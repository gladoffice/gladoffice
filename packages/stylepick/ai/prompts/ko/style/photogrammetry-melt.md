---
id: photogrammetry-melt
dimension: style
name: "녹아내린 3D 지도"
summary: "장면을 망가진 위성 사진측량 메시로 표현해요. 덩어리진 나무, 처진 지붕, 벽 아래로 늘어진 텍스처, 구멍과 잘린 타일 가장자리가 특징이에요."
swatch: ["#6F7A5A", "#A79C86", "#3E4A3A", "#C9C4B8", "#8AA0B8"]
winsBack: []
finish: [matte]
tier: short
---

## 표현 방법
피사체를 자동 재구성한 3D 지도로 보여 주세요. 가상 지구본처럼 높은 곳에서 비스듬히 내려다보세요. 나무는 땅에 붙은 울퉁불퉁한 초록 덩어리로, 가는 부분은 처지거나 녹아내리게 하고, 지붕 사진은 벽 아래로 길게 늘이세요. 메시 재구성에 실패한 곳에는 구멍을 남기고, 장면은 직선으로 잘린 가장자리에서 끝내며 그 너머는 빈 회색으로 두세요. 빛은 텍스처에 베이크한 평평한 낮빛으로 하고 실제 그림자는 없애세요.

## 포인트로 활용할 때
늘어져 뭉개진 덩어리로 녹은 나무나 지붕 하나만 가져오세요.

## 피할 것
깔끔한 로우 폴리나 게임 모델, 지도 인터페이스, 라벨과 핀, 브랜드 표시, 선명하고 정확한 기하 형태.

## 이미지 프롬프트 템플릿
`Melted 3D photogrammetry map view of {subject}: a satellite-captured mesh gone wrong, seen from a high oblique angle, trees as lumpy fused green blobs, drooping roofs and melting thin parts, photo textures smeared down vertical surfaces in long streaks, holes in the mesh, a straight cut tile edge dropping into blank grey void, flat baked-in daylight. No text, no labels, no map pins, no interface, no logos, no people, no faces.`
