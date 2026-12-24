import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../output/text-fit.js';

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

const { fitFont, textRoom, autoFit, reset } = window.CueTextFit; // the same code the output windows run
export const { AUTO_MAX } = window.CueTextFit;

// The words of one text box at basePx × scale, sized the way `fit` says ('fixed' leaves them). Looks again on
// every render, since any restyle can change the height, but only refits when something it depends on moved.
export default function FittedText({ html, style, basePx, scale = 1, minPx = 24, fit, footerRef = null, verticalAlign, autoScale }) {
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
    const now = JSON.stringify([html, style, max, minPx, fit, autoScale, verticalAlign, fonts, box.style.cssText, box.offsetLeft, box.offsetTop, box.clientWidth, box.clientHeight, foot?.textContent, foot?.offsetTop, foot?.offsetHeight]);
    if (now === fitted.current) return;
    fitted.current = now;
    reset(el);
    el.style.fontSize = max + 'px';
    if (fit === 'fixed' || !el.textContent || !box.clientHeight) return;
    const room = textRoom(box, foot, verticalAlign);
    if (fit === 'auto') autoFit(el, minPx, AUTO_MAX, room, (Number(autoScale) || 100) / 100);
    else fitFont(el, minPx, max, () => el.offsetHeight <= room + 1);
  });
  // Keyed by its words: autoFit rearranges the lines, so new words need a clean element.
  return <div key={html} ref={ref} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}
