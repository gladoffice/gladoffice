---
id: risograph
dimension: style
name: "리소그래프"
summary: "입자 있는 형광 별색 잉크, 약간의 핀 어긋남과 겹쳐 찍어 생기는 새 색."
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
---

## 표현 방법
그림을 별색 잉크 두세 가지로 분리하세요. 보통 형광 분홍, 중간 파랑, 노랑을 각각 독립된 평면 층으로 인쇄하세요. 잉크가 겹치면 곱하기 혼합으로 새 색이 나와요. 파랑 위 분홍은 보라, 파랑 위 노랑은 초록이 돼요. 층의 핀을 조금 어긋나게 해 가장자리에 단일 잉크의 가는 테두리가 드러나게 하세요. 톤은 매끈한 그라데이션 대신 입자 있는 디더 패턴으로 만드세요.

## 질감과 구도
잉크가 비도공지 위에 입자 있고 조금 불균일하게 놓이게 하세요. 단순한 평면 형태를 쓰고 겹침으로 입체감을 만드세요. 종이는 흰색이나 미색으로 유지하고 넉넉히 드러내세요. 대상은 오른쪽에 두고 왼쪽은 글자를 위한 단순한 종이로 남기되 옅은 색 하나 정도만 더하세요.

## 포인트로 활용할 때
약간 핀이 어긋난 두 잉크의 겹쳐 찍기 형태 하나만 가져오세요.

## 피할 것
매끈한 디지털 그라데이션, 검은 윤곽, 세 가지를 넘는 잉크, 완벽한 핀 맞춤, 사진 같은 디테일.

## 이미지 프롬프트 템플릿
`Risograph print of {subject} in three fluorescent spot inks (fluorescent pink, medium blue, yellow), grainy texture, slight misregistration between layers, overprinting where inks overlap to create new hues, flat shapes. No text, no logos, no people, no faces.`

## 코드 참고 사항
생성한 래스터가 입자감을 가장 잘 유지해요. UI에서는 평면 형태에 `mix-blend-mode: multiply`를 적용해 겹쳐 찍기를 흉내 내고 한 층을 1~2px 옮겨 핀 어긋남을 만든 뒤 미묘한 입자 비트맵을 더하세요. 선택한 잉크만 쓰고 글자는 짙은 잉크 색으로 유지하며 절대 순수한 검정으로 쓰지 마세요.
