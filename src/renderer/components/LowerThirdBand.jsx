import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../output/text-fit.js';
import '../../output/lt-core.js';

const W = 1920, H = 1080;

// The lower third, drawn by the same code as the real window (output/lt-core.js), filling a 1920x1080 parent.
// `payload` is what the window would be sent. The entrance isn't played: nothing in the operator animates.
export default function LowerThirdBand({ payload }) {
  const hostRef = useRef(null), band = useRef(null);
  useLayoutEffect(() => {
    const root = hostRef.current.shadowRoot || hostRef.current.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>:host { all: initial; display: block; position: absolute; inset: 0; }</style><div></div>';
    band.current = window.CueLowerThird.mount(root.lastElementChild);
    return () => band.current.destroy();
  }, []);
  useLayoutEffect(() => {
    try { band.current.show(payload); } catch (err) { console.error('[lower third] preview failed', err); band.current.clear(); }
  }, [JSON.stringify(payload)]); // by content: the operator builds it again on every render
  return <div ref={hostRef} data-lower-third />;
}

// The Lower Third size from Settings, as main sends it with every slide.
export function useLtScale() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    let on = true;
    const load = () => window.cue.settings.get('lowerthird_font_scale').then((v) => { if (on) setScale(Number(v) > 0 ? Number(v) / 100 : 1); }).catch(() => {});
    load();
    const off = window.cue.on('output:state-changed', load);
    return () => { on = false; off(); };
  }, []);
  return scale;
}

// A 1920x1080 frame scaled to whatever width it is given.
export function BandFrame({ payload, className = '', style, children }) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(0.1);
  useLayoutEffect(() => {
    const update = () => { if (wrapRef.current) setScale(wrapRef.current.offsetWidth / W); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={wrapRef} className={`w-full aspect-video relative overflow-hidden ${className}`} style={style}>
      <div style={{ position: 'absolute', top: 0, left: 0, width: W, height: H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {children}
        <LowerThirdBand payload={payload} />
      </div>
    </div>
  );
}

const CHECKS = { backgroundImage: 'repeating-conic-gradient(#1a1a1a 0% 25%, #222 0% 50%)', backgroundSize: '20px 20px', borderRadius: 8, flexShrink: 0 };

// What a song or verse looks like on the lower third. The checks show what is see-through.
export function LowerThirdPreview({ text, runs, style, copyright, copyrightAlign, copyrightStyle, maxLines = 0 }) {
  const ltFontScale = useLtScale();
  return <BandFrame style={CHECKS} payload={{ type: 'content', text: text || '', styleJson: { ...style, runs }, copyright, copyrightAlign, copyrightStyle, slideMaxLines: maxLines, ltFontScale }} />;
}
