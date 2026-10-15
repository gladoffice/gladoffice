---
id: lcd-segment
dimension: style
name: "세그먼트 LCD"
summary: "회녹색 반사형 패널 위의 고정된 어두운 도형이 켜지거나 꺼지고, 꺼진 부분도 희미한 흔적으로 남아요."
swatch: ["#B8C2A4", "#9AA68A", "#2B2F2A", "#5C6656"]
winsBack: []
finish: [matte]
tier: short
---

## 구현 방법
옛 휴대용 게임기의 인쇄된 스프라이트처럼 주제를 몇 개의 고정 도형으로 그려 각각 완전히 어둡게 켜지거나 꺼지게 하세요. 회녹색 반사형 패널에 놓고, 꺼진 세그먼트도 제자리에서 희미하게 보이게 하세요. 어두운 도형이 뒤판에 한두 픽셀 정도의 부드러운 그림자를 드리우게 하세요. 패널은 무광 플라스틱으로 둘러싸고, 서로 분리된 직사각형 상태 표시 세그먼트를 짧게 한 줄 배치하세요.

## 포인트로 활용할 때
회녹색 바탕의 짙은 회색 직사각형 LCD 세그먼트 한 줄만 가져오세요.

## 피해야 할 것
백라이트가 있는 컬러 화면, 고정 도형 대신 픽셀 격자 사용, 번쩍이는 반사광, 세그먼트의 그라데이션.

## 이미지 프롬프트 템플릿
`{subject} shown on a segment LCD screen: fixed dark liquid-crystal shapes on a grey-green reflective panel, the subject drawn only by pre-shaped segments that are on or off, faint ghost outlines of the unlit segments, a slight shadow of each segment on the backing, inside a matte plastic bezel. No text, no numerals, no logos, no faces.`
