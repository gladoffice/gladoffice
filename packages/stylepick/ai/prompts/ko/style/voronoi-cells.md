---
id: voronoi-cells
dimension: style
name: "보로노이 셀"
summary: "대상을 불규칙한 볼록 다각형 셀로 나누고, 가장자리에서는 작게, 잔잔한 부분에서는 크게 하며 각 셀을 단색으로 채워요."
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## 표현 방법
이미지 위에 시드 점을 뿌리세요. 대상의 가장자리와 세부에는 촘촘히, 빈 영역에는 성기게 놓고 각 점에 가장 가까운 평면 영역을 배정하세요. 셀마다 해당 위치의 대상에서 추출한 단색 하나로 채우고, 가늘고 밝은 틈으로 구분하세요. 셀은 몇백 개면 충분해요. 눈을 가늘게 뜨면 대상이 읽히면서 각 셀은 깔끔한 볼록 다각형으로 남게 하세요.

## 포인트로 활용할 때
크고 옅은 보로노이 셀로 된 면만 배경에 차용하세요.

## 피할 것
정육각형이나 정삼각형, 모든 곳에서 같은 크기의 셀, 셀 내부의 그라데이션, 갈라진 진흙 질감.

## 이미지 프롬프트 템플릿
`{subject} rendered as a Voronoi mosaic: the image divided into irregular convex polygon cells around scattered seed points, smaller cells along edges and details, larger cells in flat areas, each cell filled with one flat colour, thin pale gaps between cells. No text, no logos, no faces.`
