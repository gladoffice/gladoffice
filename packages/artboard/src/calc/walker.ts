// SPDX-License-Identifier: Apache-2.0
/**
 * The HTML export's live results (docs/spec/editors/presentation.md, Interactive slides,
 * Exports): one constant inline script, the same text in every export (the folder export
 * moves it to `js/site.js` like the others). On every input event, and once as it runs, it
 * reads the page's number inputs and writes each result's `textContent` from the tree in
 * its `data-calc` (`calcPayload` in ./evaluate): the same arithmetic as the shared
 * evaluator (`@gladoffice/platform/expression`, `evaluateTree`) and the same text as
 * `resultText` in ./model. No eval, no Function, no HTML sink, no request, no timer.
 *
 * Its scope is the page: the single-file export's page section (`[data-html-page]`), else
 * the document. A name no input on the page has takes its default from the payload (`v`).
 */
export const CALC_SOURCE = `(function () {
  var me = document.currentScript;
  var root = (me && me.closest && me.closest('[data-html-page]')) || document;
  var trees = [];
  function typed() {
    var out = Object.create(null);
    var inputs = root.querySelectorAll('input[type=number][name]');
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i], name = input.getAttribute('name');
      if (name in out) continue;
      var text = input.value;
      var v = Number(text.trim() === '' ? 0 : text);
      if (!isFinite(v)) v = 0;
      var lo = input.getAttribute('min'), hi = input.getAttribute('max');
      if (lo !== null && lo !== '' && v < +lo) v = +lo;
      if (hi !== null && hi !== '' && v > +hi) v = +hi;
      out[name] = v;
    }
    return out;
  }
  function walk(e, scope, d) {
    switch (e.t) {
      case 'num': return e.v;
      case 'name':
        return e.n in scope ? scope[e.n] : Object.prototype.hasOwnProperty.call(d, e.n) ? d[e.n] : NaN;
      case 'neg': return -walk(e.e, scope, d);
      case 'bin':
        var a = walk(e.a, scope, d), b = walk(e.b, scope, d);
        switch (e.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return a / b;
          case '%': return a % b;
          case '<': return a < b ? 1 : 0;
          case '<=': return a <= b ? 1 : 0;
          case '>': return a > b ? 1 : 0;
          case '>=': return a >= b ? 1 : 0;
          case '==': return a === b ? 1 : 0;
          case '!=': return a !== b ? 1 : 0;
        }
        return NaN;
      case 'call':
        var x = e.args;
        if (e.f === 'if') return walk(x[0], scope, d) ? walk(x[1], scope, d) : walk(x[2], scope, d);
        var n = [];
        for (var i = 0; i < x.length; i++) n.push(walk(x[i], scope, d));
        switch (e.f) {
          case 'round':
            var k = Math.pow(10, Math.max(-15, Math.min(15, Math.trunc(n.length > 1 ? n[1] : 0))));
            return Math.round(n[0] * k) / k;
          case 'min': return Math.min.apply(Math, n);
          case 'max': return Math.max.apply(Math, n);
          case 'sum':
            var s = 0;
            for (var j = 0; j < n.length; j++) s += n[j];
            return s;
          case 'abs': return Math.abs(n[0]);
        }
    }
    return NaN;
  }
  function format(value, p) {
    if (typeof value !== 'number' || !isFinite(value)) return '\\u2014';
    var dd = Math.max(0, Math.min(10, Math.trunc(p.d) || 0));
    var fixed = Math.abs(value).toFixed(dd);
    var parts = fixed.split('.');
    var grouped = parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
    var negative = value < 0 && Number(fixed) !== 0;
    return p.p + (negative ? '-' : '') + grouped + (parts.length > 1 ? '.' + parts[1] : '') + p.s;
  }
  var boxes = root.querySelectorAll('[data-calc]');
  for (var i = 0; i < boxes.length; i++) {
    try {
      var p = JSON.parse(boxes[i].getAttribute('data-calc'));
      if (p && p.f && p.v) trees.push({ el: boxes[i], p: p });
    } catch (err) {}
  }
  function update() {
    var scope = typed();
    for (var i = 0; i < trees.length; i++) {
      var t = trees[i];
      var text = format(walk(t.p.f, scope, t.p.v), t.p);
      if (t.el.textContent !== text) t.el.textContent = text;
    }
  }
  root.addEventListener('input', update);
  update();
})();`

/** whether exported markup has a live result (then its page carries `CALC_SOURCE`) */
export const calcNeeded = (markup: string): boolean => markup.includes(' data-calc="')
