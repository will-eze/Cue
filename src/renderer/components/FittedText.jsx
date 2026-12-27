import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../output/text-fit.js';

// How full-screen words are sized, for every output (`settings.text_fit`).
export const TEXT_FITS = [
  { id: 'auto', label: 'Auto fit', icon: 'fit_screen', about: 'A comfortable size, the same all through a song' },
  { id: 'max', label: 'Max fit', icon: 'open_in_full', about: 'Every slide as big as it goes' },
  { id: 'shrink', label: 'Shrink to fit', icon: 'close_fullscreen', about: 'Each line of a song stays on one line' },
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

export const { keepIn } = window.CueTextFit;
const { textRoom, fitWords, fitFont, reset } = window.CueTextFit; // the same code the output windows run
export const { AUTO_MAX, MAX } = window.CueTextFit;

// The words of one text box, sized the way `fit` says: one of TEXT_FITS, 'box' for basePx × scale or what fits, or
// 'fixed' for exactly that. song: the words of
// all the song's slides, which share one size. Looks again on every render, since any restyle can change the height, but only refits when something it depends on moved.
export default function FittedText({ html, style, basePx, scale = 1, minPx = 24, fit, footerRef = null, verticalAlign, autoScale, song = null }) {
  const ref = useRef(null);
  const fitted = useRef('');
  const [fonts, fontsLoaded] = useState(0);
  useEffect(() => {
    const again = () => fontsLoaded((n) => n + 1);
    document.fonts.addEventListener('loadingdone', again);
    return () => document.fonts.removeEventListener('loadingdone', again);
  }, []);
  const max = Math.round(basePx * scale);
  useLayoutEffect(() => {
    const el = ref.current, box = el.parentElement, foot = footerRef?.current;
    const now = JSON.stringify([html, song, style, max, minPx, fit, autoScale, verticalAlign, fonts, box.style.cssText.replace(/overflow: \w+;/, ''), box.offsetLeft, box.offsetTop, box.clientWidth, box.clientHeight, foot?.textContent, foot?.offsetTop, foot?.offsetHeight]);
    if (now === fitted.current) return;
    fitted.current = now;
    box.style.overflow = 'hidden'; // as the box was made: keepIn() decides at the end
    reset(el);
    el.style.fontSize = max + 'px';
    if (!el.textContent || !box.clientHeight) return;
    const room = textRoom(box, foot, verticalAlign), full = textRoom(box, null);
    if (fit === 'box') fitFont(el, minPx, max, () => el.offsetHeight <= room + 1);
    else if (fit !== 'fixed') fitWords(el, { mode: fit, size: scale, room, full, scale: (Number(autoScale) || 100) / 100, song });
    keepIn(el);
  });
  // Keyed by its words: fitWords rearranges the lines, so new words need a clean element.
  return <div key={html} ref={ref} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}
