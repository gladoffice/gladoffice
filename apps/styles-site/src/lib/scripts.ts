// SPDX-License-Identifier: Apache-2.0
// The site's two inline scripts (docs/spec/styles-site.md, Theme): the same text on every
// page, so the CSP allows each by one hash.

/** In <head>, before any style: the reader's saved theme before the first paint. */
export const THEME_HEAD = `(function(){try{var t=localStorage.getItem('gladoffice-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}})()`

/** At the end of <body>: the theme toggle (hidden without JavaScript). */
export const THEME_TOGGLE = `(function(){var r=document.documentElement,b=document.querySelector('[data-theme-toggle]');if(!b)return;var m=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)');function dark(){var t=r.getAttribute('data-theme');return t?t==='dark':!!(m&&m.matches)}function label(){var l=dark()?b.getAttribute('data-to-light'):b.getAttribute('data-to-dark');b.setAttribute('aria-label',l);b.title=l;b.setAttribute('aria-pressed',dark()?'true':'false')}b.hidden=false;label();if(m&&m.addEventListener)m.addEventListener('change',label);b.addEventListener('click',function(){var n=dark()?'light':'dark';r.setAttribute('data-theme',n);try{localStorage.setItem('gladoffice-theme',n)}catch(e){}label()})})()`
