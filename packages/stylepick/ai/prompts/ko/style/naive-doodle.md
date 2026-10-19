---
id: naive-doodle
dimension: style
name: "소박한 낙서"
summary: "흔들리는 마커 선과 휘갈긴 색칠로 스케치북 한 페이지처럼 즐겁고 자유롭게 표현해요."
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## 표현 방법
무지 종이에 펠트펜으로 빠르게, 수정 없이 그리세요. 선은 흔들리고 모서리는 조금 어긋나며 원근은 감으로 잡으세요. 흰 종이가 틈틈이 보이도록 휘갈긴 선으로 형태를 채우세요. 동그란 해, 삼각 지붕, 직사각형 문 같은 단순한 기하학 형태를 써도 좋아요.

## 질감과 구도
색이 교차하는 곳에서는 마커 자국을 겹쳐 더 진한 선을 만드세요. 소재 주위에 작은 별, 구불구불한 선, 점 같은 낙서를 조금 흩뿌리되 다섯 개를 넘지 마세요. 배경은 흰색이나 한 가지 옅은 색으로 유지해 종이에 그린 느낌이 나게 하세요. 왼쪽의 빈 종이에는 텍스트를 놓아도 되며, 손글씨나 둥근 서체가 좋아요.

## 포인트로 활용할 때
제목 가까이에 손으로 그린 구불구불한 선이나 별 몇 개만 가져오세요.

## 피할 것
깔끔한 벡터의 정밀함, 완벽한 대칭, 매끄러운 그라데이션, 사실적인 음영, 빈틈마다 빼곡히 채운 장식.

## 이미지 프롬프트 템플릿
`Naive doodle art of {subject} drawn with markers on plain paper: wobbly lines, imperfect perspective, scribbled fills, a few small doodled stars and squiggles around the subject, joyful and loose like a sketchbook page. No text, no logos, no people, no faces.`

## 코드 참고 사항
SVG로 그릴 수 있어요. 마커 선 굵기는 한 가지로 하고, 시드로 제어하는 약간 흔들리는 경로를 쓰되 로드할 때마다 무작위로 바꾸지 마세요. 선 끝은 둥글게, 색은 서너 가지로 하고 경로는 50개 미만으로 제한하세요. 렌더링한 뒤 SVG 품질 기준으로 점검하고, 뻣뻣하거나 지저분해 보이면 생성한 래스터 이미지를 쓰세요. 손글씨형 디스플레이 서체와 rough.js의 흔들리는 테두리가 어울려요.
