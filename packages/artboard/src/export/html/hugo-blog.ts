// SPDX-License-Identifier: Apache-2.0
/**
 * The Hugo project's standard pages (docs/spec/editors/website-app.md, Export › Hugo project):
 * the posts as content files, and layouts for the post, the paginated list, the category and tag
 * pages, a 404 and an RSS feed. Their markup is that of the Astro project's (astro-blog.ts), so
 * that one article CSS serves both.
 */
import { PAGES_CMS } from './pages-cms'
import { PER_PAGE, postFiles, type SiteBlog } from './site-blog'
import type { Files } from './site-project'

const POSTS = 'content/blog'

/**
 * A date as the site's language writes it, for each month: "20 de {month} …" with `{day}` and
 * `{year}`. Hugo's own dates follow a language setting that Hugo renamed between versions, and
 * have no Buddhist year.
 */
function dateTexts(lang: string): { dates: string[]; yearsAhead: number } {
  const own = new Intl.DateTimeFormat(lang).resolvedOptions().calendar
  const format = new Intl.DateTimeFormat(lang, {
    dateStyle: 'long',
    timeZone: 'UTC',
    numberingSystem: 'latn',
    calendar: own === 'buddhist' ? own : 'gregory',
  })
  let yearsAhead = 0
  const dates = Array.from({ length: 12 }, (_, month) =>
    format
      .formatToParts(new Date(Date.UTC(2001, month, 5)))
      .map(({ type, value }) => {
        if (type === 'year') yearsAhead = Number(value) - 2001
        return type === 'day' ? '{day}' : type === 'year' ? '{year}' : value
      })
      .join(''),
  )
  return { dates, yearsAhead }
}

/** whether a content adapter takes the name for a path; Hugo names the page of any other itself */
const isPath = (name: string) =>
  !name.includes('..') && name.split('/').every((part) => part.trim() && part !== '.')

interface Term {
  path: string
  title: string
  url: string
  aliases?: string[]
}

/** the categories and tags at the HTML export's addresses */
function terms({ category, tag }: SiteBlog['text']['slugs']): Term[] {
  // Hugo takes "Water" and "water" for one term: the second address leads to the first
  const found = new Map<string, Term>()
  for (const [folder, kind, slugs] of [
    ['category', 'category', category],
    ['tags', 'tag', tag],
  ] as const)
    for (const [title, slug] of Object.entries(slugs)) {
      if (!isPath(title)) continue
      const path = `${folder}/${title}`
      const key = path.toLowerCase().replace(/ /g, '-')
      const url = `/${kind}/${slug}/`
      const known = found.get(key)
      if (known) (known.aliases ??= []).push(url)
      else found.set(key, { path, title, url })
    }
  return [...found.values()]
}

const CONTENT = `{{- /* The blog's own page, and the pages of the categories and tags the site was exported with: their
addresses are the exported website's. Hugo adds one for each new category and tag. */ -}}
{{- $text := resources.Get "blog.json" | transform.Unmarshal -}}
{{- $.AddPage (dict "kind" "section" "path" "blog" "title" $text.blog) -}}
{{- range $text.terms -}}
{{- $.AddPage (merge . (dict "kind" "term")) -}}
{{- end -}}
`

const PARTIALS: Record<string, string> = {
  'text.html': `{{- /* The generated pages' texts: assets/blog.json. */ -}}
{{- return (resources.Get "blog.json" | transform.Unmarshal) -}}
`,
  'posts.html': `{{- /* The published posts, newest first. */ -}}
{{- return (where site.RegularPages "Section" "blog") -}}
`,
  'heading.html': `{{- /* A generated page's heading: "Category: Bread" for a category. */ -}}
{{- $text := partialCached "text.html" "" -}}
{{- $heading := .Title -}}
{{- if eq .Kind "404" -}}{{- $heading = $text.notFound -}}
{{- else if eq .Kind "term" -}}
{{- $heading = replace (cond (eq .Data.Singular "tag") $text.tag $text.category) "{name}" .Title -}}
{{- end -}}
{{- return $heading -}}
`,
  'address.html': `{{- /* An address from the site's root, such as "/assets/bread.webp", with the site's folder before it. */ -}}
{{- $to := . -}}
{{- if and (hasPrefix $to "/") (not (hasPrefix $to "//")) -}}
{{- $to = printf "%s%s" ("" | relURL) (strings.TrimPrefix "/" $to) -}}
{{- end -}}
{{- return $to -}}
`,
  'date.html': `{{- $text := partialCached "text.html" "" -}}
{{- $shown := index $text.dates (sub (int .Date.Month) 1) -}}
{{- $shown = replace $shown "{day}" (string .Date.Day) -}}
{{- $shown = replace $shown "{year}" (string (add .Date.Year $text.yearsAhead)) -}}
<time datetime="{{ .Date.Format "2006-01-02" }}">{{ $shown }}</time>
{{- /* no line end */ -}}
`,
  'post-list.html': `{{- /* A list of posts: the blog's pages, a category's and a tag's. */ -}}
{{- $text := partialCached "text.html" "" -}}
{{- $root := "" | relURL -}}
{{- $categories := slice -}}
{{- $seen := slice -}}
{{- range partialCached "posts.html" "" -}}
{{- range .GetTerms "category" -}}
{{- if not (in $seen .RelPermalink) -}}
{{- $seen = $seen | append .RelPermalink -}}
{{- $categories = $categories | append . -}}
{{- end -}}
{{- end -}}
{{- end -}}
<h1 class="article__title">{{ partial "heading.html" .page }}</h1>
{{ with $categories }}<nav class="article__tags" aria-label="{{ $text.blog }}">
<a href="{{ $root }}blog/">{{ $text.allPosts }}</a>
{{ range . }}<a href="{{ .RelPermalink }}">{{ .LinkTitle }}</a>
{{ end }}</nav>
{{ end }}<ul class="post-list">
{{ range .posts }}<li class="post-card">
{{ with .Params.image }}<img src="{{ partial "address.html" . }}" alt="" loading="lazy">{{ end }}
<p class="article__meta">{{ partial "date.html" . }}{{ with .Params.category }} · {{ . }}{{ end }}</p>
<h2><a href="{{ .RelPermalink }}">{{ .Title }}</a></h2>
{{ with or .Params.excerpt .Params.lead }}<p>{{ . }}</p>{{ end }}
</li>
{{ end }}</ul>
`,
}

const POST = `{{ define "main" }}
{{- $text := partialCached "text.html" "" -}}
{{- $posts := partialCached "posts.html" "" -}}
{{- $newer := "" -}}
{{- $older := "" -}}
{{- $page := . -}}
{{- range $i, $post := $posts -}}
{{- if eq $post.Path $page.Path -}}
{{- if $i -}}{{- $newer = index $posts (sub $i 1) -}}{{- end -}}
{{- if lt (add $i 1) (len $posts) -}}{{- $older = index $posts (add $i 1) -}}{{- end -}}
{{- end -}}
{{- end -}}
<article>
{{ with .Params.category }}<p class="article__category">{{ if $text.lists }}{{ range $page.GetTerms "category" }}<a href="{{ .RelPermalink }}">{{ .LinkTitle }}</a>{{ end }}{{ else }}{{ . }}{{ end }}</p>{{ end }}
<h1 class="article__title">{{ .Title }}</h1>
<p class="article__meta">{{ partial "date.html" . }}{{ with .Params.author }} · {{ . }}{{ end }}</p>
{{ with .Params.lead }}<p class="article__lead">{{ . }}</p>{{ end }}
{{ with .Params.image }}<figure class="article__picture"><img src="{{ partial "address.html" . }}" alt="{{ $page.Params.imageAlt }}"></figure>{{ end }}
<div class="article__body">{{ .Content }}</div>
{{ with .Params.tags }}<p class="article__tags">{{ if $text.lists }}{{ range $page.GetTerms "tags" }}<a href="{{ .RelPermalink }}">{{ .LinkTitle }}</a>{{ end }}{{ else }}{{ range . }}<span>{{ . }}</span>{{ end }}{{ end }}</p>{{ end }}
<nav class="article__nav">
{{ with $older }}<a rel="prev" href="{{ .RelPermalink }}">{{ $text.previous }}: {{ .Title }}</a>{{ else }}<span></span>{{ end }}
{{ with $newer }}<a rel="next" href="{{ .RelPermalink }}">{{ $text.next }}: {{ .Title }}</a>{{ end }}
</nav>
</article>
{{ end }}
`

const BLOG = `{{ define "main" }}
{{- $text := partialCached "text.html" "" -}}
{{- $pages := .Paginate (partialCached "posts.html" "") ${PER_PAGE} -}}
{{ partial "post-list.html" (dict "page" . "posts" $pages.Pages) }}
{{- if gt $pages.TotalPages 1 }}<nav class="article__nav">
{{ with $pages.Prev }}<a rel="prev" href="{{ .URL }}">{{ $text.newer }}</a>{{ else }}<span></span>{{ end }}
{{ with $pages.Next }}<a rel="next" href="{{ .URL }}">{{ $text.older }}</a>{{ end }}
</nav>{{ end }}
{{ end }}
`

const TERM = `{{ define "main" }}
{{ partial "post-list.html" (dict "page" . "posts" .Pages) }}
{{ end }}
`

const NOT_FOUND = `{{ define "main" }}
{{- $text := partialCached "text.html" "" -}}
<h1 class="article__title">{{ $text.notFound }}</h1>
<p class="article__lead">{{ $text.notFoundText }}</p>
<p><a class="article__button" href="{{ "" | relURL }}">{{ $text.home }}</a></p>
{{ end }}
`

const FEED = `{{- $text := partialCached "text.html" "" -}}
{{ \`<?xml version="1.0" encoding="UTF-8"?>\` | safeHTML }}
<rss version="2.0"><channel><title>{{ $text.site }}</title><link>{{ "" | absURL }}</link><description>{{ $text.site }}</description><language>{{ $text.lang }}</language>
{{- range partialCached "posts.html" "" }}<item><title>{{ .Title }}</title><link>{{ .Permalink }}</link><guid>{{ .Permalink }}</guid><pubDate>{{ .Date.UTC.Format "Mon, 02 Jan 2006 15:04:05 GMT" }}</pubDate>{{ with or .Params.excerpt .Params.lead }}<description>{{ . }}</description>{{ end }}</item>{{ end }}</channel></rss>
`

/** as the designed pages' links: one to another site opens in a new tab */
const LINK = `{{- $to := partial "address.html" .Destination -}}
{{- if findRE "(?i)^(tel|sms):" $to -}}{{- $to = safeURL $to -}}{{- end -}}
<a href="{{ $to }}"{{ with .Title }} title="{{ . }}"{{ end }}{{ if findRE "(?i)^https?:" .Destination }} target="_blank" rel="noopener noreferrer"{{ end }}>{{ .Text }}</a>
{{- /* no line end */ -}}
`

const IMAGE = `<img src="{{ partial "address.html" .Destination }}" alt="{{ .PlainText }}"{{ with .Title }} title="{{ . }}"{{ end }}>
{{- /* no line end */ -}}
`

const ARCHETYPE = `---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
date: {{ time.Now.Format "2006-01-02" }}
draft: true
---
`

/** the project's files for `blog`: posts, layouts, styles and texts */
export function hugoBlogFiles(blog: SiteBlog): Files {
  const out: Files = new Map()
  const { slugs, ...text } = blog.text
  const texts = { ...text, ...dateTexts(text.lang), terms: blog.lists ? terms(slugs) : [] }
  out.set('assets/blog.json', `${JSON.stringify(texts, null, 2)}\n`)
  out.set('static/css/article.css', blog.css)
  out.set(PAGES_CMS, blog.cms({ articles: POSTS, pictures: 'static/assets' }))
  out.set('archetypes/blog.md', ARCHETYPE)
  for (const [name, layout] of Object.entries(PARTIALS))
    out.set(`layouts/_partials/${name}`, layout)
  out.set('layouts/_markup/render-link.html', LINK)
  out.set('layouts/_markup/render-image.html', IMAGE)
  out.set('layouts/blog/page.html', POST)
  // a category or tag of signs alone ("..") would be the page of the folder, or of the whole site
  const named = (name: string) => /[\p{L}\p{N}]/u.test(name)
  const posts = blog.posts.map((each) => {
    const { category, tags, ...post } = each.post
    return {
      ...each,
      post: {
        ...post,
        ...(category && named(category) ? { category } : {}),
        ...(tags ? { tags: tags.filter(named) } : {}),
      },
    }
  })
  for (const [slug, front, markdown] of postFiles({ ...blog, posts })) {
    // a folder with an index.md is one page to Hugo
    const [file, more] = slug === 'index' ? ['index-post', '\nurl: /blog/index/'] : [slug, '']
    // the one brace in Markdown that Hugo reads: a shortcode's (`<` is escaped already)
    const body = markdown.replace(/\{\{%/g, '{{\\%')
    out.set(`${POSTS}/${file}.md`, `---\n${front}${more}\n---\n\n${body}`)
  }
  if (blog.lists) {
    out.set('content/_content.gotmpl', CONTENT)
    out.set('layouts/blog/section.html', BLOG)
    out.set('layouts/term.html', TERM)
    out.set('layouts/rss.xml', FEED)
  }
  if (blog.notFound) out.set('layouts/404.html', NOT_FOUND)
  return out
}
