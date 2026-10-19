---
id: pixel-8bit
dimension: style
name: "8ビットピクセルアート"
summary: "大きく見えるピクセル、スプライトごとの少ない色数、平坦な背景で、1980年代半ばの家庭用ゲーム機を思わせます。"
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
---

## 表現方法
幅約128ピクセルのとても小さなグリッドで制作し、ニアレストネイバー法で拡大して、各ピクセルを輪郭のはっきりした正方形にしてください。約25色の固定パレットから各スプライトに3色と透明を割り当て、アンチエイリアスやディザによるグラデーションは使わないでください。背景は単色かシンプルな反復タイルにし、被写体は高さ数十ピクセルの判別しやすいシルエットにしてください。生成画像も同様に縮小、減色、拡大してください。

## アクセントとして
大きなピクセルのスプライトを1つ、または正方形のピクセルタイルを1列だけ取り入れてください。

## 避けること
ぼけたピクセルや不均一なピクセル、滑らかなグラデーション、スプライトあたり4色を超える色、異なるピクセルサイズの混在、高解像度の細部。

## 画像生成プロンプトのテンプレート
`8-bit pixel art of {subject}: very low resolution, chunky square pixels, three colours per sprite from a limited palette, no anti-aliasing, no dithering, flat colour background or simple tiles, readable silhouette. No text, no logos, no faces.`
