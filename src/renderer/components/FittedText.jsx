import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

// How full-screen words are sized, for every output (`settings.text_fit`).
export const TEXT_FITS = [
  { id: 'auto', label: 'Auto fit', icon: 'fit_screen' },
  { id: 'shrink', label: 'Shrink to fit', icon: 'close_fullscreen' },
  { id: 'fixed', label: 'Fixed size', icon: 'format_size' },
];

export function useTextFit() {
  const [fit, setFit] = useState('auto');
  useEffect(() => {
    let on = true;
    const load = () => window.cue.settings.get('text_fit').then((v) => { if (on) setFit(TEXT_FITS.some((f) => f.id === v) ? v : 'auto'); });
    load();
    const off = window.cue.on('output:state-changed', load);
    return () => { on = false; off(); };
  }, []);
  return fit;
}

// ── Text fitting: mirrored in output/fullscreen.js, keep identical ─────────
// Largest font size from minPx to maxPx at which fits() holds.
function fitFont(el, minPx, maxPx, fits) {
  el.style.fontSize = maxPx + 'px';
  if (fits()) return maxPx;
  let lo = Math.min(minPx, maxPx), hi = maxPx;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    el.style.fontSize = mid + 'px';
    if (fits()) lo = mid; else hi = mid;
  }
  el.style.fontSize = lo + 'px';
  return lo;
}
// Height the words may take: the text box, less whatever the reference line under it
// covers (centred text grows both ways, so it gives that up twice).
function textRoom(box, footer, verticalAlign) {
  const cs = getComputedStyle(box);
  const top = parseFloat(cs.paddingTop) || 0;
  const full = box.clientHeight - top - (parseFloat(cs.paddingBottom) || 0);
  if (!footer || !footer.textContent || verticalAlign === 'bottom') return full;
  const clear = footer.offsetTop - box.offsetTop - top - footer.offsetHeight * 0.4;
  const room = Math.min(full, verticalAlign === 'top' ? clear : 2 * clear - full);
  return room < full / 2 ? full : room; // a reference placed up among the words: leave it be
}
// Auto fit: the words fill the box. A line breaks only when that makes them at least 30%
// bigger, a lyric line breaks once at most (in even halves), and a word never breaks.
export const AUTO_MAX = 200; // px on a 1080 screen, so a one-word slide doesn't fill the wall
function autoFit(el, minPx, maxPx, room) {
  const css = el.style, wrap = css.whiteSpace, brk = css.wordBreak;
  const fits = () => el.offsetHeight <= room + 1 && el.scrollWidth <= el.clientWidth + 1;
  // Only a line that is its own block can be balanced.
  if (!/<(?!br)/.test(el.innerHTML)) el.innerHTML = el.innerHTML.split(/<br>|\n/).map((l) => `<div>${l.trim() ? l : '<br>'}</div>`).join('');
  css.textWrap = 'balance';
  css.wordBreak = 'normal';
  const lines = el.children.length > 1 ? [...el.children].filter((c) => c.textContent.length <= 60) : [];
  const wrapped = fitFont(el, minPx, maxPx, () => {
    const row = parseFloat(getComputedStyle(el).lineHeight);
    return fits() && lines.every((c) => c.offsetHeight < row * 2.5);
  });
  css.whiteSpace = 'pre';
  const whole = fitFont(el, minPx, maxPx, fits);
  const keep = fits() && whole * 1.3 >= wrapped;
  css.whiteSpace = wrap;
  css.wordBreak = brk;
  css.fontSize = (keep ? whole : wrapped) + 'px';
}

// The words of one text box at basePx × scale, sized the way `fit` says ('fixed' leaves them).
// No deps on purpose: any restyle can change the height.
export default function FittedText({ html, style, basePx, scale = 1, minPx = 24, fit, footerRef = null, verticalAlign }) {
  const ref = useRef(null);
  const [, fontsLoaded] = useState(0);
  useEffect(() => {
    const again = () => fontsLoaded((n) => n + 1);
    document.fonts.addEventListener('loadingdone', again);
    return () => document.fonts.removeEventListener('loadingdone', again);
  }, []);
  const max = Math.round(basePx * scale);
  useLayoutEffect(() => {
    const el = ref.current;
    el.style.fontSize = max + 'px';
    el.style.textWrap = '';
    if (fit === 'fixed' || !el.textContent || !el.parentElement.clientHeight) return;
    const room = textRoom(el.parentElement, footerRef?.current, verticalAlign);
    if (fit === 'auto') autoFit(el, minPx, AUTO_MAX, room);
    else fitFont(el, minPx, max, () => el.offsetHeight <= room + 1);
  });
  return <div ref={ref} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}
