---
id: academic-paper
dimension: style
name: "Typeset academic paper"
summary: "The page of a typeset scientific paper: a centred title and author block, an abstract, numbered sections in a classic book serif, two justified columns, equations, numbered figures with captions and ruled tables."
swatch: ["#FFFFFF", "#111111", "#1F4E9C", "#6B6B6B", "#D9D9D9"]
tier: full
---

## How it works
Compose like a paper set in a scientific typesetting system. A centred title in a larger serif, an author and affiliation block, then a short indented abstract in a smaller size. The body is a classic book serif (a modern-style or transitional face with fine contrast), justified, often in two columns, with numbered sections and subsections in bold ("1 Introduction", "2.1 Method"). Display equations are centred with a number at the right margin; inline maths is italic. Figures are simple line plots and diagrams with thin black axes, framed by a numbered caption below ("Figure 2."); tables use only three horizontal rules (top, middle, bottom) and no vertical lines. References are a numbered list in a smaller size; citations are bracketed numbers. Links and references can be a quiet blue; red only marks one highlighted result.

## Texture and composition
White, quiet and dense, with narrow gutters, generous outer margins and a page number at the foot. Everything aligns to the text block; nothing floats free.

## As an accent
Borrow only a numbered caption under a thin-lined plot, or a three-rule table.

## Avoid
White-space-heavy laboratory branding with large photographs (that is the research institute convention); asymmetric grids and red colour fields (Swiss style); large photographs and big italic display headlines (editorial magazine design); sans-serif body text; coloured boxes, gradients and icons; real paper titles, real author names and real journal logos.

## Image prompt template
`Flat scan of a typeset scientific paper page about {subject}: white paper, a centred title block, two justified columns of fine book serif text as blurred unreadable lines, a centred display equation with a number in the right margin, a simple line plot with thin black axes and a numbered caption, a table with three horizontal rules, page number at the foot. Text as blurred unreadable lines. No readable words, no logos, no people, no faces.`

## Code notes
Use a book serif with true italics and old-style or lining figures, `text-align: justify` with `hyphens: auto`, CSS columns for two-column text and counters for section, figure and equation numbers. Render equations with MathML where possible. Tables use `border-top`, one middle rule and `border-bottom` only. Motion is none, or a calm fade.
