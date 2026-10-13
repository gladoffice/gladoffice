---
id: photo-editorial
dimension: style
name: "自然光编辑摄影"
summary: "窗边自然光下安静、真实的照片，看得见材料，阴影柔和。"
swatch: ["#F2EEE8", "#3A3632", "#A89F94", "#7C8B74", "#C9A27E"]
winsBack: []
finish: [matte]
tier: full
---

## 做法
用一侧的日光拍真实的物件，通常是上午的窗光。镜头用接近人眼的焦段(约 35 到 50 毫米),光圈适度放大，让主体清晰、背景缓缓虚化。颜色贴近肉眼所见，略微偏淡，绝不加浓。如实呈现材料：木头的纹理、杯子的釉面、亚麻的织纹。

## 质感与构图
画面一侧保持安静，比如背光的墙面或桌面，留给文字。阴影柔和，朝背光方向退去。物件像有人随手放下那样摆，不要排成一排;彼此略有遮挡，画面才有层次。桌沿和地平线保持水平。主体约占画面三分之二。

## 作为点缀时
只借一样：侧光下真实材质的特写，用作一张辅助图。

## 避免
HDR、过饱和、图库式摆拍、大面积圆形光斑、镜头光晕、重暗角、从前到后全部清晰。

## 生图提示词模板
`Editorial lifestyle photograph of {subject}. Soft window daylight from the left, late morning. 35mm lens at f/2, gentle shallow depth of field, natural slightly muted colours, real material textures, soft shadows. No text, no logos, no people, no faces.`

## 代码实现提示
图像必须是真实或生成的照片，不要用 CSS 或 SVG 模仿。底色取照片里偏暖的浅中性色，正文用深暖灰，页边距宽裕。图片用 object-fit: cover,安静的一侧贴着文字。
