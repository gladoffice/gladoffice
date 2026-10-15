---
id: led-matrix
dimension: style
name: "LED 도트 매트릭스 디스플레이"
summary: "검정 패널 위에 둥근 LED를 격자로 놓고, 두세 가지 선명한 색과 부드러운 빛 번짐으로 주제를 밝혀요."
swatch: ["#000000", "#1A1A1A", "#FF3B30", "#FFB800", "#34C759"]
winsBack: [glow, pure-black]
finish: [fluorescent]
tier: short
---

## 구현 방법
검정 패널에 둥근 LED를 가로 60~100개의 격자로 배치하세요. 두세 가지 선명한 색으로 점을 켜 주제를 그리고, 각 점은 하나의 순색과 작고 부드러운 빛 번짐으로 표현하세요. 꺼진 다이오드도 어두운 회색 원으로 보이게 하세요. 원으로 만든 픽셀 아트처럼 형태를 각지게 만드세요. 패널은 약간 비스듬히 보여 주되 점은 둥글게 유지하고 케이스 가장자리도 화면에 넣으세요.

## 포인트로 활용할 때
검정 바탕에 켜진 둥근 LED 띠만 가져오세요.

## 피해야 할 것
정사각형 픽셀, 읽을 수 있는 스크롤 문구, 점 사이를 잇는 매끄러운 그라데이션, 격자가 사라질 만큼 강한 빛 번짐.

## 이미지 프롬프트 템플릿
`{subject} shown on an LED dot-matrix display: a grid of round LEDs on a black panel, the subject drawn by lit dots in two or three bright colours, unlit diodes faintly visible as dark grey dots, soft bloom around each lit LED, panel seen slightly off-axis. No readable text, no logos, no faces.`
