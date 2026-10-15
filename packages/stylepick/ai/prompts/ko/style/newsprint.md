---
id: newsprint
dimension: style
name: "신문 망점"
summary: "누렇게 변한 신문용지에 검정 한 색의 굵은 망점을 찍고 잉크 번짐, 뒷면 비침, 조금 흐린 스크린을 표현해요."
swatch: ["#E8E0C9", "#3A3835", "#7D7A72", "#BDB59F"]
winsBack: []
finish: [matte]
tier: short
---

## 구현 방법
이미지를 45도 방향의 거친 망점으로 검정 잉크 한 색으로 변환하고 읽는 거리에서도 점이 보이게 하세요. 얇고 누런 신문용지에 인쇄해 어두운 곳에서는 점이 부풀어 합쳐지고 밝은 곳에서는 끊어지며 섬유가 보이게 하세요. 인쇄기가 빨리 돌아간 것처럼 뒷면 페이지가 희미하게 비치고 조금 흐리게 하세요. 대비는 적당히 유지하세요. 신문의 검정은 짙은 회색이에요.

## 포인트로 활용할 때
사진 한 장의 거친 망점 처리나 점으로 된 구분선만 가져오세요.

## 피할 것
컬러, 매끈한 사진처럼 보일 만큼 미세한 망점, 선명한 벡터 점, 순백 종이, 읽을 수 있는 제목이나 본문 단.

## 이미지 프롬프트 템플릿
`Coarse black halftone newspaper print of {subject}: large visible dots at 45 degrees, ink spread in the shadows, slight blur, thin yellowed newsprint with fibres and faint show-through, dark grey blacks. No readable text, no headlines, no logos, no faces.`
