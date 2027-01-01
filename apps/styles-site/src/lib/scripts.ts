// SPDX-License-Identifier: Apache-2.0
// The site's own inline scripts (docs/spec/styles-site.md, The preview bar, Pictures
// lightbox; the theme and the top bar's are the main site's, Top bar): the same
// text on every page, so the CSP allows each by one hash.

/**
 * The preview's language menu (The preview bar, Languages of the preview), inside STYLE_TOP:
 * the language button opens its menu on mouse hover (closing a moment after the pointer
 * leaves, so it can reach the menu), on keyboard focus, on Enter, Space or ArrowDown and on a
 * tap (which toggles it); the arrow keys, Home and End move between the languages, Enter or a
 * click picks one (the frame and the Use link follow it), Escape closes it and gives the focus
 * back to the button, as does a click outside or the focus leaving it.
 */
const PREVIEW_LANG = `var lb=f.querySelector('[data-preview-lang]'),use=f.querySelector('.frame-use');if(w&&lb){var lw=lb.parentNode,ll=lw.querySelector('[role=menu]'),items=[].slice.call(ll.querySelectorAll('[role=menuitemradio]')),timer=0,touch=false;lw.hidden=false;var open=function(focus){clearTimeout(timer);ll.hidden=false;lb.setAttribute('aria-expanded','true');if(focus){var c=items.filter(function(x){return x.getAttribute('aria-checked')==='true'})[0]||items[0];c.focus()}};var back=false;var close=function(focus){clearTimeout(timer);ll.hidden=true;lb.setAttribute('aria-expanded','false');if(focus){back=true;lb.focus();back=false}};var isOpen=function(){return !ll.hidden};lw.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse')open()});lw.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse'){clearTimeout(timer);timer=setTimeout(function(){if(!lw.contains(d.activeElement))close()},250)}});lb.addEventListener('pointerdown',function(e){touch=e.pointerType!=='mouse'});lb.addEventListener('click',function(){if(touch&&isOpen())close();else open();touch=false});lb.addEventListener('focus',function(){if(!back&&lb.matches(':focus-visible'))open()});lb.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();open(true)}else if(e.key==='ArrowUp'){e.preventDefault();open();items[items.length-1].focus()}else if(e.key==='Escape'&&isOpen()){e.preventDefault();close(true)}});var pick=function(x){items.forEach(function(y){y.setAttribute('aria-checked',y===x?'true':'false')});w.src=x.getAttribute('data-src');if(use)use.href=x.getAttribute('data-use');close(true)};items.forEach(function(x,k){x.addEventListener('click',function(){pick(x)});x.addEventListener('keydown',function(e){var go=function(n){e.preventDefault();items[(n+items.length)%items.length].focus()};if(e.key==='ArrowDown')go(k+1);else if(e.key==='ArrowUp')go(k-1);else if(e.key==='Home')go(0);else if(e.key==='End')go(items.length-1);else if(e.key==='Escape'){e.preventDefault();close(true)}else if(e.key==='Tab')close()})});lw.addEventListener('focusout',function(e){if(!lw.contains(e.relatedTarget))close()});d.addEventListener('pointerdown',function(e){if(isOpen()&&!lw.contains(e.target))close()})}`

/**
 * The full-screen preview's sizing (The preview bar, Full screen, Resizable), inside STYLE_TOP:
 * the window keeps 16 px of room on each side and 320 px at least, stays centred (so a border
 * moves the size by twice the pointer's travel), and its border sliders step 10 px (Shift:
 * 100 px), Home and End going to the limits. The borders need room 640 px wide and 352 high.
 */
export const PREVIEW_SIZE = `var pvMin=320,pvRoom=16;var pvMax=function(room){return Math.max(pvMin,room-2*pvRoom)};var pvClamp=function(v,max){return Math.round(Math.min(max,Math.max(pvMin,v)))};var pvDrag=function(v,travel){return v+travel*2};var pvKey=function(key,shift,v,max){var step=shift?100:10;return key==='ArrowLeft'||key==='ArrowDown'?v-step:key==='ArrowRight'||key==='ArrowUp'?v+step:key==='Home'?pvMin:key==='End'?max:null};var pvFits=function(w,h){return w>=640&&h>=pvMin+2*pvRoom};`

/**
 * The full-screen button and, in full screen, the preview's resizable window (Resizable): the
 * window's size follows `want` (Infinity: the full size), clamped to the room under the bar.
 * STYLE_TOP is one function scope, so its names stay apart from the lightbox's (pvStage, not stage).
 */
const PREVIEW_FULL = `if(u&&f.requestFullscreen&&d.fullscreenEnabled){${PREVIEW_SIZE}var pvStage=f.querySelector('.frame-stage'),pvBox=f.querySelector('.frame-box'),ex=f.querySelector('[data-preview-width]'),ey=f.querySelector('[data-preview-height]'),ec=f.querySelector('[data-preview-corner]'),badge=f.querySelector('.frame-size'),want=[1/0,1/0],mw=0,mh=0,bw=0,bh=0;
var lay=function(){var on=!!(pvStage&&pvBox&&ex&&ey&&ec&&d.fullscreenElement===f&&pvFits(pvStage.clientWidth,pvStage.clientHeight));f.classList.toggle('sized',on);if(!on){if(pvBox)pvBox.style.width=pvBox.style.height='';return}mw=pvMax(pvStage.clientWidth);mh=pvMax(pvStage.clientHeight);bw=pvClamp(want[0],mw);bh=pvClamp(want[1],mh);pvBox.style.width=bw+'px';pvBox.style.height=bh+'px';[[ex,bw,mw],[ey,bh,mh]].forEach(function(a){a[0].setAttribute('aria-valuemax',a[2]);a[0].setAttribute('aria-valuenow',a[1]);a[0].setAttribute('aria-valuetext',a[1]+' px')});if(badge)badge.textContent=bw+' \u00d7 '+bh};
var resize=function(w,h){want=[w,h];lay()};
var full=function(){var on=d.fullscreenElement===f,l=u.getAttribute(on?'data-exit':'data-enter');u.setAttribute('aria-label',l);u.title=l;want=[1/0,1/0];lay()};u.hidden=false;d.addEventListener('fullscreenchange',full);addEventListener('resize',lay);u.addEventListener('click',function(){var p=d.fullscreenElement===f?d.exitFullscreen():f.requestFullscreen();if(p&&p.catch)p.catch(function(){})});
if(ex&&ey&&ec)[[ex,'x'],[ey,'y'],[ec,'xy']].forEach(function(a){var el=a[0],ax=a[1];el.addEventListener('pointerdown',function(e){if(e.button)return;e.preventDefault();if(el.setPointerCapture)el.setPointerCapture(e.pointerId);f.classList.add('dragging');el.classList.add('dragging');var x0=e.clientX,y0=e.clientY,w0=bw,h0=bh;var mv=function(e){resize(ax==='y'?bw:pvClamp(pvDrag(w0,e.clientX-x0),mw),ax==='x'?bh:pvClamp(pvDrag(h0,e.clientY-y0),mh))};var up=function(){f.classList.remove('dragging');el.classList.remove('dragging');el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up)};el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)});el.addEventListener('dblclick',function(){resize(1/0,1/0)});if(ax!=='xy')el.addEventListener('keydown',function(e){var x=ax==='x',v=pvKey(e.key,e.shiftKey,x?bw:bh,x?mw:mh);if(v===null)return;e.preventDefault();e.stopPropagation();if(x)resize(pvClamp(v,mw),bh);else resize(bw,pvClamp(v,mh))})})}`

/**
 * At the end of a style page's top: the live preview's full-screen (resizable) and colour-scheme buttons
 * and its language selector (hidden without JavaScript; the scheme reaches the sandboxed
 * frame by postMessage, lib/preview.mjs, and again whenever the frame loads another
 * language) and the pictures lightbox, which zooms with the wheel and pans by dragging.
 */
export const STYLE_TOP = `(function(){var d=document,r=d.documentElement,f=d.querySelector('.top-preview.live .frame');if(f){var w=f.querySelector('iframe'),s=f.querySelector('[data-preview-scheme]'),u=f.querySelector('[data-preview-full]');if(w&&s){var m=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)'),t=r.getAttribute('data-theme'),dark=t?t==='dark':!!(m&&m.matches);var post=function(){try{w.contentWindow.postMessage({type:'gladoffice-scheme',scheme:dark?'dark':'light'},'*')}catch(e){}};var show=function(){var l=s.getAttribute(dark?'data-to-light':'data-to-dark');s.setAttribute('aria-label',l);s.title=l;s.setAttribute('aria-pressed',dark?'true':'false')};s.hidden=false;show();w.addEventListener('load',post);post();s.addEventListener('click',function(){dark=!dark;show();post()})}${PREVIEW_LANG}${PREVIEW_FULL}}var g=d.querySelector('dialog.lightbox'),links=[].slice.call(d.querySelectorAll('.top-pictures a.pic-open'));if(g&&g.showModal&&links.length){var img=g.querySelector('.lb-img'),stage=g.querySelector('.lb-stage'),fit=g.querySelector('.lb-fit'),cap=g.querySelector('.lb-caption'),num=g.querySelector('.lb-count'),i=0,from=null;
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

/**
 * A style page's contents (Style page, Contents; StyleContents.astro): the section in view is
 * the current entry (`aria-current`), found when a heading crosses a line just under the top
 * bar, where a contents link puts it (an IntersectionObserver), and kept in view inside the
 * list when the list scrolls, unless the keyboard is in it (the focused link would be scrolled
 * away); Intro is current above the first heading, and at the foot of
 * the page the last heading in the window. After a jump the section is held under the bar
 * while the thumbnails above it load and grow. The bar's button (narrower than the side column) opens
 * the list as a popover: its `aria-expanded` follows it, a link closes it, and Esc and a click
 * outside close it natively, giving the focus back to the button.
 */
export const TOC_SCRIPT = `(function(){var d=document,nav=d.getElementById('toc');if(!nav)return;
var button=d.querySelector('[popovertarget=toc]'),links=[].slice.call(nav.querySelectorAll('a'));
var heads=links.slice(1).map(function(a){return d.getElementById(decodeURIComponent(a.hash.slice(1)))});
var current=null,open=function(){try{return nav.matches(':popover-open')}catch(e){return false}};
var reveal=function(a){var r=a.getBoundingClientRect(),n=nav.getBoundingClientRect();if(nav.scrollHeight<=nav.clientHeight||!n.height)return;if(r.top<n.top+28||r.bottom>n.bottom-8)nav.scrollTop+=r.top-n.top-(n.height-r.height)/2};
var mark=function(a){if(a===current)return;if(current)current.removeAttribute('aria-current');a.setAttribute('aria-current','true');current=a;if(!nav.querySelector(':focus-visible'))reveal(a)};
var bar=d.querySelector('.shell-bar'),edge=function(){return Math.round((bar?bar.getBoundingClientRect().bottom:0)+48)};
var pick=function(){var line=edge(),k=-1,i;for(i=0;i<heads.length;i++)if(heads[i]&&heads[i].getBoundingClientRect().top<=line)k=i;
if(innerHeight+scrollY>=d.documentElement.scrollHeight-2)for(i=heads.length-1;i>k;i--)if(heads[i]&&heads[i].getBoundingClientRect().top<innerHeight){k=i;break}
mark(k<0?links[0]:links[k+1])};
if('IntersectionObserver' in window){var io=new IntersectionObserver(pick,{rootMargin:'0px 0px '+(edge()-innerHeight)+'px 0px'});heads.forEach(function(h){if(h)io.observe(h)});var foot=d.querySelector('.site-footer');if(foot)new IntersectionObserver(pick).observe(foot)}
pick();
// the thumbnails above a section load as it comes into view and push it down: after a jump,
// the section is put back under the bar until they settle or the reader scrolls
var body=d.querySelector('.style-body'),hold=null,let_go=function(){if(hold){hold.disconnect();hold=null}};
var keep=function(t){let_go();if(!t||!body||!('ResizeObserver' in window))return;var until=Date.now()+3000;hold=new ResizeObserver(function(){if(Date.now()>until)return let_go();t.scrollIntoView();pick()});hold.observe(body)};
['wheel','touchstart','keydown','pointerdown'].forEach(function(e){addEventListener(e,let_go,{passive:true})});
// at the foot of the page the list stands partly behind the bar: Firefox does not scroll the
// page for a link focused there
nav.addEventListener('focusin',function(e){var y=e.target.getBoundingClientRect().top-edge()+40;if(y<0&&e.target.matches(':focus-visible'))scrollBy(0,y)});
links.forEach(function(a,i){a.addEventListener('click',function(){if(open())nav.hidePopover();keep(i?heads[i-1]:null)})});
if(button){button.setAttribute('aria-expanded','false');nav.addEventListener('toggle',function(e){var on=e.newState==='open';button.setAttribute('aria-expanded',String(on));if(on&&current)reveal(current)})}})()`
