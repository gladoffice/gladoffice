---
id: dither-1bit
dimension: style
name: "1ビットディザリング"
summary: "白と黒のピクセルだけを使い、すべての灰色を規則的なパターンや誤差拡散の点で表現します。"
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
---

## 表現方法
画像を幅512ピクセル程度の低解像度の白黒に変換し、平滑化せずに拡大してください。中間調はすべてピクセルのパターンで作ってください。空などの滑らかな領域には規則的なクロスハッチの格子を、有機的な面には誤差拡散の点を使ってください。黒ベタから白まで少なくとも5段階の見分けられる階調を保ち、主題のシルエットが残るように強いコントラストで照らしてください。

## アクセントとして使う場合
ディザリングで作った灰色の帯を1本だけ、テクスチャとして取り入れてください。

## 避けること
灰色のピクセルや滑らかに処理した輪郭、ぼやけた拡大、色味、細かすぎて均一な灰色に見えるパターンは避けてください。

## 画像生成プロンプトのテンプレート
`{subject} as a 1-bit dithered image: only black and white pixels, mid-tones built from ordered Bayer crosshatch patterns and error-diffusion speckle, crisp square pixels with no anti-aliasing, low resolution, strong contrast. No text, no logos, no faces.`
