// SPDX-License-Identifier: Apache-2.0
// The site's own inline scripts (docs/spec/styles-site.md, The preview bar, Pictures
// lightbox; the theme and the top bar's are the main site's, Top bar): the same
// text on every page, so the CSP allows each by one hash.

/**
 * At the end of a style page's top: the live preview's full-screen and colour-scheme buttons
 * and its language selector (hidden without JavaScript; the scheme reaches the sandboxed
 * frame by postMessage, lib/preview.mjs, and again whenever the frame loads another
 * language) and the pictures lightbox, which zooms with the wheel and pans by dragging.
 */
export const STYLE_TOP = `(function(){var d=document,r=d.documentElement,f=d.querySelector('.top-preview.live .frame');if(f){var w=f.querySelector('iframe'),s=f.querySelector('[data-preview-scheme]'),u=f.querySelector('[data-preview-full]');if(w&&s){var m=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)'),t=r.getAttribute('data-theme'),dark=t?t==='dark':!!(m&&m.matches);var post=function(){try{w.contentWindow.postMessage({type:'gladoffice-scheme',scheme:dark?'dark':'light'},'*')}catch(e){}};var show=function(){var l=s.getAttribute(dark?'data-to-light':'data-to-dark');s.setAttribute('aria-label',l);s.title=l;s.setAttribute('aria-pressed',dark?'true':'false')};s.hidden=false;show();w.addEventListener('load',post);post();s.addEventListener('click',function(){dark=!dark;show();post()})}var sel=f.querySelector('[data-preview-lang]'),use=f.querySelector('.frame-use');if(w&&sel){sel.parentNode.hidden=false;sel.addEventListener('change',function(){var o=sel.options[sel.selectedIndex];w.src=o.getAttribute('data-src');if(use)use.href=o.getAttribute('data-use')})}if(u&&f.requestFullscreen&&d.fullscreenEnabled){var full=function(){var l=u.getAttribute(d.fullscreenElement===f?'data-exit':'data-enter');u.setAttribute('aria-label',l);u.title=l};u.hidden=false;d.addEventListener('fullscreenchange',full);u.addEventListener('click',function(){var p=d.fullscreenElement===f?d.exitFullscreen():f.requestFullscreen();if(p&&p.catch)p.catch(function(){})})}}var g=d.querySelector('dialog.lightbox'),links=[].slice.call(d.querySelectorAll('.top-pictures a.pic-open'));if(g&&g.showModal&&links.length){var img=g.querySelector('.lb-img'),stage=g.querySelector('.lb-stage'),fit=g.querySelector('.lb-fit'),cap=g.querySelector('.lb-caption'),num=g.querySelector('.lb-count'),i=0,from=null;
// zoom (Pictures lightbox, Zoom): a transform on the picture, around the pointer, clamped to the stage
var z=1,x=0,y=0,drag=null,moved=false;
var paint=function(){img.style.transform=z===1?'':'translate('+x+'px,'+y+'px) scale('+z+')';img.classList.toggle('zoomed',z>1);if(fit)fit.hidden=z===1};
var centre=function(){var o=g.getBoundingClientRect();return[o.left+img.offsetLeft+img.offsetWidth/2,o.top+img.offsetTop+img.offsetHeight/2]};
var clamp=function(){var r=stage.getBoundingClientRect(),w=img.offsetWidth*z,h=img.offsetHeight*z,c=centre(),cx=c[0],cy=c[1];var lim=function(c,t,size,lo,hi){var a=c+t-size/2,e=c+t+size/2;if(size>hi-lo){if(a>lo)t-=a-lo;else if(e<hi)t+=hi-e}else{if(a<lo)t+=lo-a;else if(e>hi)t-=e-hi}return t};x=lim(cx,x,w,r.left,r.right);y=lim(cy,y,h,r.top,r.bottom)};
var zoom=function(to,px,py){to=Math.min(8,Math.max(1,to));if(to===1){z=1;x=0;y=0;paint();return}var c=centre(),cx=c[0],cy=c[1],k=to/z;x=px-cx-k*(px-cx-x);y=py-cy-k*(py-cy-y);z=to;clamp();paint()};
var reset=function(){z=1;x=0;y=0;drag=null;paint()};
g.addEventListener('wheel',function(e){e.preventDefault();var dy=e.deltaMode===1?e.deltaY*16:e.deltaY;zoom(z*Math.exp(-dy*0.002),e.clientX,e.clientY)},{passive:false});
img.addEventListener('dblclick',function(e){e.preventDefault();if(z>1)reset();else zoom(2,e.clientX,e.clientY)});
img.addEventListener('pointerdown',function(e){if(z===1||e.button)return;e.preventDefault();drag={id:e.pointerId,sx:e.clientX,sy:e.clientY,x:x,y:y};moved=false;img.setPointerCapture(e.pointerId);img.classList.add('panning')});
img.addEventListener('pointermove',function(e){if(!drag||e.pointerId!==drag.id)return;var dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;if(Math.abs(dx)+Math.abs(dy)>3)moved=true;x=drag.x+dx;y=drag.y+dy;clamp();paint()});
var end=function(){drag=null;img.classList.remove('panning')};img.addEventListener('pointerup',end);img.addEventListener('pointercancel',end);
if(fit)fit.addEventListener('click',reset);
var go=function(n){i=(n+links.length)%links.length;var a=links[i],p=a.querySelector('img'),alt=p?p.alt:'';reset();img.src=a.href;img.alt=alt;cap.textContent=alt;if(num)num.textContent=(i+1)+' / '+links.length};links.forEach(function(a,k){a.addEventListener('click',function(e){if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();from=a;go(k);g.showModal()})});var on=function(sel,fn){var b=g.querySelector(sel);if(b)b.addEventListener('click',fn)};on('.lb-prev',function(){go(i-1)});on('.lb-next',function(){go(i+1)});on('.lb-close',function(){g.close()});g.addEventListener('keydown',function(e){if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go(i+(e.key==='ArrowLeft'?-1:1))}});
// a drag never closes it; a click outside the picture does
g.addEventListener('click',function(e){if(moved){moved=false;return}if(e.target===g||e.target.classList.contains('lb-stage')||e.target.classList.contains('lb-bar'))g.close()});g.addEventListener('close',function(){reset();if(from)from.focus()})}})()`
