---
id: photo-bw
dimension: style
name: "흑백 다큐멘터리"
summary: "가용광으로 찍은 입자감 있는 은염 사진으로, 진짜 검정과 담백한 정직함을 보여 줘요."
swatch: ["#F4F4F2", "#141414", "#5C5C5C", "#A3A3A3"]
winsBack: []
finish: [matte]
tier: full
---

## 표현 방법
가용광만으로 촬영하고 진짜 검정, 깨끗한 흰색, 그 사이 최소 다섯 단계의 구분되는 회색을 갖춘 흑백으로 인화하세요. 고감도 필름처럼 고르고 눈에 보이는 입자를 표현하세요. 사진은 그 자리에 있는 것을 기록하게 하세요. 예쁘게 보이려고 배치하지 말고 아무것도 보정으로 지우지 마세요.

## 질감과 구성
목격자처럼 눈높이나 조금 높은 곳에서 구도를 잡으세요. 색 대신 강한 명암으로 대상을 배경과 분리하세요. 한쪽의 어둡거나 단순한 부분에 글자를 위한 공간을 두세요. 각도 자체가 이야기의 일부가 아니라면 수직선은 곧게 유지하세요. 문이나 창문 같은 작은 광원 하나로 이미지에 무게를 주세요.

## 포인트로 활용할 때
전체 계조와 입자감 있는 흑백 처리만 보조 이미지 한두 장에 활용하세요.

## 피할 요소
세피아나 파란 조색, HDR 후광, 진짜 검정 없는 평평한 중간 회색, 가짜 필름 테두리, 입자처럼 보이는 디지털 노이즈, 연출한 포즈.

## 이미지 생성 프롬프트 템플릿
`Black-and-white documentary photograph of {subject}, silver gelatin print look, deep blacks and bright whites, visible film grain, available light only, quiet and honest. No text, no logos, no people, no faces.`

## 코드 구현 참고
사진은 반드시 래스터 이미지를 사용하세요. 진짜 흑백 원본이 없을 때만 컬러 원본을 `filter: grayscale(1) contrast(1.1)`로 변환하세요. 흰색이나 아주 연한 회색 바탕과 거의 검은 글자를 쓰고 모든 색조는 사진이 담당하게 하세요. 색 포인트는 피하되 필요하면 차분한 잉크색 하나만 쓰세요.
