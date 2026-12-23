import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import SlideList from '../components/SlideList';
import { itemDisplayName } from '../utils/rundownLabel';
import { combo } from '../utils/shortcuts';

const MOD_GO = combo('mod', 'G');
const MOD_CLEAR = combo('mod', '.');
import { renderWithRuns, renderTextContent, copyrightCss, buildDecorationCss, buildBoxFillCss, resolveLtStyle, accentRuleStyle, BgVideo } from '../components/SongEditor';
import FittedText, { TEXT_FITS, AUTO_MAX } from '../components/FittedText';
import AnchoredMenu from '../components/AnchoredMenu';
import { Icon } from '../ui/kit';
import TreatmentOverlays, { glassBoxStyle } from '../components/TreatmentOverlays';
import { flatTextCss, buildBarBg as buildGraphicBarBg, fmtDuration as fmtGfxDuration, fmtClock as fmtGfxClock, CD_DEFAULT_BOX, TIME_BASE as GFX_TIME_BASE, MSG_BASE as GFX_MSG_BASE } from '../components/GraphicsEditor';
import { mediaUrl } from '../utils/mediaUrl';
import { mergeSlideStyle } from '../utils/themeStyle';
import { safeParse } from '../utils/safeParse';
import { resolveLtPages } from '../../shared/presentation-lt-text';

const GFX_BOX_DEFAULT = { x: 4, y: 70, w: 55, h: 22 };
const GFX_NAME_BASE  = { fontSize: 54, color: '#ffffff', fontWeight: 700 };
const GFX_TITLE_BASE = { fontSize: 28, color: '#adc6ff', fontWeight: 500 };

// Self-ticking countdown/clock for the live monitor — mirrors graphics-overlay.js.
// The bus carries the resolved anchor (endsAt/startAt); we recompute from Date.now().
function OverlayCountdown({ cd }) {
  const [, force] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);

  const st  = (cd.style && cd.style.time)    || {};
  const mst = (cd.style && cd.style.message) || {};
  const box = st.textBox || CD_DEFAULT_BOX;
  const vAlign = st.verticalAlign || 'center';
  const hAlign = st.align === 'left' ? 'flex-start' : st.align === 'right' ? 'flex-end' : 'center';

  // While paused, freeze the readout against the frozen instant (mirrors graphics-overlay.js).
  const now = cd.paused ? (cd.frozenAt || Date.now()) : Date.now();
  let timeText, msgText = cd.label || '';
  if (cd.mode === 'clock') timeText = fmtGfxClock(new Date(now), cd.format, cd.showSeconds);
  else if (cd.mode === 'countup') timeText = fmtGfxDuration((now - cd.startAt) / 1000);
  else {
    const rem = (cd.endsAt - now) / 1000;
    if (rem <= 0) {
      if (cd.onEnd === 'overflow') {
        timeText = '+' + fmtGfxDuration(-rem);
      } else {
        timeText = '0:00';
        msgText = cd.endMessage || cd.label || '';
      }
    } else {
      timeText = fmtGfxDuration(Math.ceil(rem));
    }
  }

  return (
    <div style={{
      position: 'absolute', left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`,
      background: buildGraphicBarBg(st.ltBar), padding: '16px 32px', boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
      justifyContent: vAlign === 'top' ? 'flex-start' : vAlign === 'bottom' ? 'flex-end' : 'center',
      alignItems: hAlign,
    }}>
      {msgText && <div style={flatTextCss(mst, GFX_MSG_BASE)}>{msgText}</div>}
      <div style={{ ...flatTextCss(st, GFX_TIME_BASE), whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{timeText}</div>
    </div>
  );
}

// Renders the live broadcast-graphics overlay (name/title bug, ticker, custom HTML)
// on top of a lower-third live monitor — mirrors output/lowerthird.js exactly.
function GraphicsOverlayLayer({ overlay }) {
  if (!overlay) return null;
  const nt = overlay.nameTitle, tk = overlay.ticker, cu = overlay.custom, cd = overlay.countdown;
  if (!nt && !tk && !cu && !cd) return null;

  // Background media: priority countdown > custom > nameTitle > ticker (mirrors graphics-overlay.js).
  const bgSlot = (cd && cd.bgPath && cd) || (cu && cu.bgPath && cu) || (nt && nt.bgPath && nt) || (tk && tk.bgPath && tk) || null;
  const bgUrl  = bgSlot ? mediaUrl(bgSlot.bgPath) : null;
  const bgFit  = bgSlot?.bgFit || 'cover';
  const bgIsVideo = bgSlot?.bgPath && /\.(mp4|mov|webm|avi)$/i.test(bgSlot.bgPath.toLowerCase());

  let bug = null;
  if (nt) {
    const st = nt.style || {};
    const box = (st.name && st.name.textBox) || GFX_BOX_DEFAULT;
    const vAlign = (st.name && st.name.verticalAlign) || 'bottom';
    bug = (
      <div style={{
        position: 'absolute', left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`,
        background: buildGraphicBarBg(st.name?.ltBar), padding: '12px 32px', boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        justifyContent: vAlign === 'top' ? 'flex-start' : vAlign === 'center' ? 'center' : 'flex-end',
      }}>
        <div style={flatTextCss(st.name, GFX_NAME_BASE)}>{nt.name || ''}</div>
        {nt.title && <div style={{ ...flatTextCss(st.title, GFX_TITLE_BASE), marginTop: 4 }}>{nt.title}</div>}
      </div>
    );
  }

  return (
    <>
      {bgUrl && (
        bgIsVideo
          ? <video src={bgUrl} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: bgFit }} autoPlay loop muted playsInline />
          : <img src={bgUrl} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: bgFit }} alt="" />
      )}
      {bug}
      {tk && <OverlayTicker tk={tk} />}
      {cd && cd.mode && <OverlayCountdown cd={cd} />}
      {cu && (
        <iframe title="overlay-custom" sandbox="allow-same-origin"
          style={{ position: 'absolute', inset: 0, width: NATIVE_W, height: NATIVE_H, border: 0, background: 'transparent' }}
          srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent;font-family:Inter,system-ui,sans-serif}.cue-root{position:absolute;inset:0}</style></head><body><div class="cue-root cue-in">${cu.html}</div></body></html>`} />
      )}
    </>
  );
}

// Crawling ticker for the live monitor — scrolls horizontally exactly like the
// output (output/graphics-overlay.js): inner starts off the right edge
// (padding-left:100%) and animates to translateX(-100%); duration = travel
// distance / speed. Keyframes `cue-ticker-crawl` live in index.css.
function OverlayTicker({ tk }) {
  const innerRef = useRef(null);
  const [dur, setDur] = useState(20);
  const st = tk.style || {};
  const top = st.position === 'top';
  const barBg = st.bar ? buildGraphicBarBg({ color: st.bar.color, opacity: st.bar.opacity, solid: true }) : 'rgba(12,14,18,0.9)';

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const distance = el.scrollWidth;
    const spd = Math.max(20, Number(tk.speed) || 100);
    setDur(distance / spd);
  }, [tk.text, tk.style, tk.speed]);

  return (
    <div style={{ position: 'absolute', left: 0, right: 0, [top ? 'top' : 'bottom']: 0, height: 72, background: barBg,
      borderTop: top ? 'none' : '3px solid #4d8eff', borderBottom: top ? '3px solid #4d8eff' : 'none',
      display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
      <div ref={innerRef} style={{ ...flatTextCss(st, { fontSize: 30, color: '#fff', fontWeight: 500 }), whiteSpace: 'nowrap',
        flexShrink: 0, paddingLeft: '100%', lineHeight: '72px', textAlign: 'left', willChange: 'transform',
        animation: `cue-ticker-crawl ${dur}s linear infinite` }}>
        {tk.text}
      </div>
    </div>
  );
}

function buildBarBg(ltBar) {
  if (!ltBar) return 'transparent';
  if (ltBar.css) return ltBar.css;
  const c  = ltBar.color   ?? '#000000';
  const op = ltBar.opacity ?? 0.8;
  const r  = parseInt(c.slice(1, 3), 16) || 0;
  const g  = parseInt(c.slice(3, 5), 16) || 0;
  const b  = parseInt(c.slice(5, 7), 16) || 0;
  if (ltBar.solid) return `rgba(${r},${g},${b},${op})`;
  return `linear-gradient(to top, rgba(${r},${g},${b},${op}) 0%, rgba(${r},${g},${b},${(op * 0.7).toFixed(2)}) 70%, transparent 100%)`;
}

const NATIVE_W = 1920;
const NATIVE_H = 1080;

// Position (seconds) derived from the shared transport — identical maths to the
// output players, so the operator UI agrees with every audience surface.
function transportPosition(t, duration) {
  if (!t || !t.active) return 0;
  const now = Date.now();
  const ref = (t.pausedAt != null) ? t.pausedAt : now;
  let pos = (ref - t.startAt) / 1000 * (t.rate || 1);
  if (pos < 0) pos = 0;
  if (duration > 0) pos = t.loop ? pos % duration : Math.min(pos, duration);
  return pos;
}

function fmtClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// Probes media duration without showing the element. Covers both video and audio.
function useMediaDuration(path, type) {
  const [duration, setDuration] = useState(0);
  useEffect(() => {
    setDuration(0);
    if (!path || (type !== 'video' && type !== 'audio')) return;
    const el = document.createElement(type === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.src = mediaUrl(path);
    const onMeta = () => { if (Number.isFinite(el.duration)) setDuration(el.duration); };
    el.addEventListener('loadedmetadata', onMeta);
    return () => { el.removeEventListener('loadedmetadata', onMeta); try { el.src = ''; } catch {} };
  }, [path, type]);
  return duration;
}

// Muted preview video locked to the shared transport — same wall-clock + smooth
// playbackRate convergence used by the output players. Always silent (the operator
// preview never carries program audio).
function SyncedVideo({ src, transport, loop, style }) {
  const ref = useRef(null);
  const transportRef = useRef(transport);
  transportRef.current = transport;
  const tickRef = useRef(() => {});

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    try { v.preservesPitch = true; } catch {}

    const computeExpected = () => {
      const t = transportRef.current;
      if (!t || !t.active) return null;
      const dur = v.duration;
      const now = Date.now();
      const r = (t.pausedAt != null) ? t.pausedAt : now;
      let pos = (r - t.startAt) / 1000 * (t.rate || 1);
      if (pos < 0) pos = 0;
      if (Number.isFinite(dur) && dur > 0) pos = loop ? pos % dur : Math.min(pos, dur);
      return pos;
    };

    const wrappedDelta = (cur, expected, dur) => {
      let d = cur - expected;
      if (loop && Number.isFinite(dur) && dur > 0) {
        if (d > dur / 2) d -= dur; else if (d < -dur / 2) d += dur;
      }
      return d;
    };

    const tick = () => {
      const t = transportRef.current;
      if (!t || !t.active) return;
      const expected = computeExpected();
      if (expected == null) return;
      const dur = v.duration;
      if (t.pausedAt != null) {
        if (!v.paused) v.pause();
        v.playbackRate = 1;
        if (Number.isFinite(expected) && Math.abs((v.currentTime || 0) - expected) > 0.05) {
          try { v.currentTime = expected; } catch {}
        }
        return;
      }
      if (v.paused) v.play().catch(() => {});
      const base = t.rate || 1;
      const drift = wrappedDelta(v.currentTime || 0, expected, dur);
      if (Math.abs(drift) > 0.5) { try { v.currentTime = expected; } catch {} v.playbackRate = base; }
      else { let rr = base * (1 - drift * 0.5); rr = Math.max(base * 0.94, Math.min(base * 1.06, rr)); v.playbackRate = rr; }
    };
    tickRef.current = tick;

    const onMeta = () => {
      const expected = computeExpected();
      if (expected != null && Number.isFinite(expected)) { try { v.currentTime = expected; } catch {} }
      tick();
    };
    v.addEventListener('loadedmetadata', onMeta, { once: true });
    if (v.readyState >= 1) onMeta();

    const id = setInterval(tick, 250);
    return () => { v.removeEventListener('loadedmetadata', onMeta); clearInterval(id); };
  }, [src, loop]); // eslint-disable-line react-hooks/exhaustive-deps

  // Snap immediately on pause/play/seek instead of waiting for the next tick.
  useEffect(() => { tickRef.current(); }, [transport]);

  return <video ref={ref} src={src} loop={loop} style={style} muted playsInline />;
}

// Confidence-monitor — a layout-driven mirror of the customisable stage display
// (output/stage.js). Reads the selected channel's per-channel layout (subscribing to
// stage:layout) and renders the same positioned elements at native 1920×1080, binding
// the live slide / next / transport it already receives. The timer/message tickers show
// their idle state here (the operator doesn't track stage timer/message state in this
// panel). Parallel renderer to the plain-DOM template, same as StreamLayoutEditor.
const STAGE_DEFAULT_ELEMENTS = [
  { id: 'clock',   type: 'clock',          x: 2.5, y: 2.5,  w: 30.5, h: 12, hour12: true, showSeconds: true },
  { id: 'timer',   type: 'timer',          x: 34.5, y: 2.5, w: 31,   h: 12, showBar: true },
  { id: 'video',   type: 'videoCountdown', x: 67,  y: 2.5,  w: 30.5, h: 12 },
  { id: 'current', type: 'currentText',    x: 2.5, y: 16,   w: 95,   h: 54, align: 'center', color: '#ffffff', fit: 'auto', showRef: true },
  { id: 'next',    type: 'nextText',       x: 2.5, y: 71.5, w: 95,   h: 14, color: 'rgba(255,255,255,0.4)', align: 'center' },
  { id: 'message', type: 'message',        x: 2.5, y: 87.5, w: 95,   h: 10, align: 'center' },
];
const alignJustify = (a) => (a === 'left' ? 'flex-start' : a === 'right' ? 'flex-end' : 'center');

function StageMonitor({ slide, item, slides, slideIdx, copyrightText, copyrightRight, transport, hideText, channelId }) {
  const [elements, setElements] = useState(null);
  const [clock, setClock] = useState('');
  useEffect(() => {
    const fmt = () => setClock(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    fmt();
    const id = setInterval(fmt, 1000);
    return () => clearInterval(id);
  }, []);

  // Load + live-subscribe to this channel's layout.
  useEffect(() => {
    if (channelId == null) { setElements(STAGE_DEFAULT_ELEMENTS); return; }
    let alive = true;
    window.cue.output.stage.getLayout(channelId).then((l) => { if (alive) setElements(l.elements); });
    const off = window.cue.on('stage:layout', (p) => { if (p && p.channelId === channelId) setElements(p.elements); });
    return () => { alive = false; if (off) off(); };
  }, [channelId]);

  const els = elements || STAGE_DEFAULT_ELEMENTS;
  const isMediaItem = item?.item_type === 'media';
  const mediaPath   = isMediaItem ? item?.asset?.path : null;
  const isVideo     = mediaPath && /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(mediaPath);
  const live = {
    clock,
    currentText: slide?.content || '',
    nextText:    slides[slideIdx + 1]?.content || '',
    refText:     copyrightRight ? copyrightText : null,
    isVideo, mediaPath, transport, item, hideText,
  };

  return (
    <div style={{ width: NATIVE_W, height: NATIVE_H, position: 'relative', background: '#0c0e12', fontFamily: 'Inter, sans-serif', color: '#e2e2e8' }}>
      {els.map((el, i) => (
        <div key={el.id} style={{ position: 'absolute', left: `${el.x}%`, top: `${el.y}%`, width: `${el.w}%`, height: `${el.h}%`, zIndex: i + 1, overflow: 'hidden' }}>
          <StageElement el={el} live={live} />
        </div>
      ))}
    </div>
  );
}

// Auto-fit mirror of stage.js fitNode() for the currentText element.
// Binary-searches the largest font-px that fits vertically — identical algorithm.
function StageCurrentText({ el, live }) {
  const boxRef  = useRef(null);
  const textRef = useRef(null);
  const refRef  = useRef(null);

  useLayoutEffect(() => {
    const box    = boxRef.current;
    const textEl = textRef.current;
    if (!box || !textEl) return;
    if (el.fit === 'fixed') { textEl.style.fontSize = (el.fontPx || 88) + 'px'; return; }

    const cs     = getComputedStyle(box);
    let availH   = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 4;
    if (refRef.current) availH -= refRef.current.offsetHeight + 8;
    if (availH <= 10) return;

    const wCap  = box.clientWidth * 0.6;
    const hiCap = Math.min(availH * 0.88, wCap, 400);

    textEl.style.fontSize = hiCap + 'px';
    if (textEl.scrollHeight <= availH) return;

    let lo = 8, hi = hiCap;
    while (hi - lo > 1) {
      const mid = (lo + hi) / 2;
      textEl.style.fontSize = mid + 'px';
      if (textEl.scrollHeight <= availH) lo = mid; else hi = mid;
    }
    textEl.style.fontSize = lo + 'px';
  }, [live.currentText, live.refText, el.fit, el.fontPx]);

  return (
    <div ref={boxRef} style={{ width: '100%', height: '100%', position: 'relative', background: '#0c0e12', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2% 4%', overflow: 'hidden', textAlign: 'center' }}>
      {live.isVideo ? (
        live.transport?.active
          ? <SyncedVideo src={mediaUrl(live.mediaPath)} transport={live.transport} loop={!!live.item?.media_loop} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} />
          : <video src={mediaUrl(live.mediaPath)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} autoPlay loop muted />
      ) : !live.hideText && (
        <>
          {live.refText && el.showRef !== false && (
            <div ref={refRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: '1.5% 6% 0', textAlign: 'center', fontSize: 34, fontWeight: 600, letterSpacing: '0.04em', color: '#adc6ff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{live.refText}</div>
          )}
          <div ref={textRef} style={{ fontWeight: 700, lineHeight: 1.15, color: el.color || '#ffffff', whiteSpace: 'pre-wrap', wordBreak: 'break-word', textAlign: el.align || 'center', width: '100%', overflow: 'hidden' }}>{live.currentText}</div>
        </>
      )}
    </div>
  );
}

// One positioned stage element, rendered at native scale with live content bound in.
function StageElement({ el, live }) {
  const Bar = ({ label, value, valColor, children }) => (
    <div style={{ width: '100%', height: '100%', background: '#1a1c20', border: '1px solid rgba(255,255,255,0.07)', display: 'flex', flexDirection: 'column', alignItems: alignJustify(el.align), justifyContent: 'center', gap: 8, overflow: 'hidden', padding: '0 2%' }}>
      {label && <div style={{ fontSize: 13, fontWeight: 500, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#424754', whiteSpace: 'nowrap' }}>{label}</div>}
      <div style={{ fontSize: 48, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums', color: valColor }}>{value}</div>
      {children}
    </div>
  );
  switch (el.type) {
    case 'clock':          return <Bar label={el.label} value={live.clock} valColor="#adc6ff" />;
    case 'timer':          return <Bar label={el.label} value="00:00" valColor="#2a2e38">{el.showBar !== false && <div style={{ width: '65%', height: 4, background: 'rgba(255,255,255,0.07)', borderRadius: 99, overflow: 'hidden' }}><div style={{ height: '100%', width: '100%', background: '#2a2e38' }} /></div>}</Bar>;
    case 'elapsedTimer':   return <Bar label={el.label} value="00:00" valColor="#2a2e38" />;
    case 'videoCountdown': return <Bar label={el.label} value="--:--" valColor="#2a2e38" />;
    case 'message':        return (
      <div style={{ width: '100%', height: '100%', background: '#1a1c20', border: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', justifyContent: el.align === 'left' ? 'flex-start' : el.align === 'right' ? 'flex-end' : 'center', padding: '0 4%' }}>
        <div style={{ fontSize: 14, fontWeight: 500, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'rgba(140,144,159,0.25)' }}>NO MESSAGES</div>
      </div>
    );
    case 'staticText':     return (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: el.align === 'left' ? 'flex-start' : el.align === 'right' ? 'flex-end' : 'center', color: el.color || '#e2e2e8', fontSize: (el.fontPx || 32), fontWeight: 600, textAlign: el.align || 'center', whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflow: 'hidden', padding: '0 2%' }}>
        {el.text || ''}
      </div>
    );
    case 'nextText':       return (
      <div style={{ width: '100%', height: '100%', background: '#0c0e12', display: 'flex', alignItems: 'baseline', gap: '1.5%', padding: '1.2% 4%', overflow: 'hidden' }}>
        {el.label && <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 500, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#4d8eff', whiteSpace: 'nowrap' }}>{el.label}</span>}
        <span style={{ flex: 1, minWidth: 0, fontSize: (el.fontPx || 26), fontWeight: 400, lineHeight: 1.3, color: el.color || 'rgba(255,255,255,0.4)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflow: 'hidden', textAlign: el.align || 'center' }}>{live.nextText || '—'}</span>
      </div>
    );
    case 'currentText':    return <StageCurrentText el={el} live={live} />;
    default: return null;
  }
}

// Presentation slide — a multi-element canvas, rendered at native 1920×1080 inside
// MonitorFrame's already-scaled box. JSX mirror of fullscreen.js renderElements (the
// React monitor and plain-DOM output template intentionally keep parallel renderers).
function PresentationCanvas({ elements, backgroundPath, hideText, contentScale = 1 }) {
  const sorted = [...(elements || [])].sort((a, b) => (a.z || 0) - (b.z || 0));
  return (
    <>
      {backgroundPath && (
        <div style={{ position: 'absolute', inset: 0 }}>
          {/\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(backgroundPath)
            ? <video src={mediaUrl(backgroundPath)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} autoPlay loop muted />
            : <img src={mediaUrl(backgroundPath)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />}
        </div>
      )}
      {!hideText && sorted.map((el, i) => {
        const box = {
          position: 'absolute',
          left: `${el.x ?? 0}%`, top: `${el.y ?? 0}%`,
          width: `${el.w ?? 20}%`, height: `${el.h ?? 20}%`,
          transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
          opacity: el.opacity != null ? el.opacity : undefined,
          zIndex: el.z != null ? el.z : undefined,
          overflow: 'hidden',
          boxSizing: 'border-box',
        };
        if (el.type === 'text') {
          const s = el.style || {};
          const shadow = s.textShadow;
          const shadowCss = shadow?.enabled
            ? `${shadow.x ?? 0}px ${shadow.y ?? 2}px ${shadow.blur ?? 16}px ${shadow.color ?? '#000'}`
            : 'none';
          return (
            <div key={el.id || i} style={{ ...box, display: 'flex', flexDirection: 'column',
              justifyContent: s.verticalAlign === 'top' ? 'flex-start' : s.verticalAlign === 'bottom' ? 'flex-end' : 'center',
              ...buildBoxFillCss(s.boxFill) }}>
              <FittedText fit={contentScale > 1 ? 'shrink' : 'fixed'} basePx={Number(s.fontSize) || 48} scale={contentScale} minPx={Number(s.fontSize) || 48} style={{ width: '100%', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                fontFamily: s.fontFamily || 'Inter',
                textAlign: s.align || 'center',
                fontWeight: s.bold ? 700 : 400,
                fontStyle: s.italic ? 'italic' : 'normal',
                textDecoration: buildDecorationCss(s),
                textTransform: s.uppercase ? 'uppercase' : 'none',
                color: s.color || '#ffffff',
                lineHeight: s.lineSpacing ? String(s.lineSpacing) : '1.25',
                letterSpacing: s.letterSpacing ? `${s.letterSpacing}em` : undefined,
                textShadow: shadowCss,
                WebkitTextStroke: (s.textStroke?.enabled) ? `${s.textStroke.width ?? 2}px ${s.textStroke.color ?? '#000'}` : undefined,
              }} html={renderTextContent(el.text || '', s.runs, s, 1, Number(s.fontSize) || 48)} />
            </div>
          );
        }
        if (el.type === 'image' && el.path) {
          const fit = el.fit === 'cover' ? 'cover' : 'contain';
          const isVideo = el.mediaType === 'video' || /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(el.path);
          return (
            <div key={el.id || i} style={box}>
              {isVideo
                ? <video src={mediaUrl(el.path)} style={{ width: '100%', height: '100%', objectFit: fit }} autoPlay loop muted />
                : <img src={mediaUrl(el.path)} style={{ width: '100%', height: '100%', objectFit: fit }} alt="" />}
            </div>
          );
        }
        if (el.type === 'shape') {
          const stroke = el.stroke || {};
          const shapeStyle = el.shape === 'line'
            ? { background: stroke.color || el.fill || '#fff' }
            : {
                background: el.fill || 'transparent',
                border: (stroke.color && stroke.width) ? `${stroke.width}px solid ${stroke.color}` : undefined,
                borderRadius: el.shape === 'ellipse' ? '50%' : (el.radius ? `${el.radius}px` : undefined),
              };
          return <div key={el.id || i} style={box}><div style={{ width: '100%', height: '100%', ...shapeStyle }} /></div>;
        }
        return null;
      })}
    </>
  );
}

// Split-verse (compare) blocks for the monitor — mirrors the output templates'
// stacked two-translation layout (fullscreen.js / lowerthird.js). Each block keeps the
// shared verse style at a reduced size, with its attribution inline beneath.
// Split-verse (compare) block — mirrors fullscreen.js / lowerthird.js: the two stacked
// translations are auto-fit to the largest font (≤ maxFontPx) that fits maxHeightPx, so
// short verses fill the area and long readings shrink. A thin rule separates them.
function SplitVerses({ verses, baseStyle, maxFontPx, maxHeightPx, runs, scale = 1, emBase = 0, attrColor }) {
  const ref = useRef(null);
  const [fontPx, setFontPx] = useState(maxFontPx);
  useLayoutEffect(() => {
    const el = ref.current;
    const cap = Math.max(18, maxFontPx);
    if (!el || !maxHeightPx) { setFontPx(cap); return; }
    el.style.fontSize = cap + 'px';
    let best = cap;
    if (el.scrollHeight > maxHeightPx) {
      let lo = 18, hi = cap;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        el.style.fontSize = mid + 'px';
        if (el.scrollHeight <= maxHeightPx) lo = mid; else hi = mid;
      }
      best = lo;
    }
    setFontPx(best);
  }, [verses, maxFontPx, maxHeightPx, scale]);
  return (
    <div ref={ref} style={{ ...baseStyle, fontSize: fontPx + 'px', maxHeight: maxHeightPx ? maxHeightPx + 'px' : undefined, overflow: 'hidden' }}>
      {verses.map((b, i) => (
        <div key={i} style={i ? { marginTop: '0.5em', paddingTop: '0.55em', borderTop: '2px solid rgba(255,255,255,0.22)' } : undefined}>
          <div dangerouslySetInnerHTML={{ __html: renderWithRuns(b.text || '', runs, scale, emBase) }} />
          <div style={{ fontSize: '0.42em', opacity: 0.78, fontWeight: 600, letterSpacing: '0.03em', marginTop: '0.18em', color: attrColor || undefined }}>
            {b.attribution}
          </div>
        </div>
      ))}
    </div>
  );
}

// Live video input monitor — renders the low-rate JPEG thumbnail stream pushed by
// main's NDI receiver (decoded frames pushed over IPC, NOT a screen-capture loop).
// previewStart/Stop are ref-counted per source in main, so the preview and live
// monitors can both subscribe to the same camera safely.
function LiveInputMonitor({ liveInput }) {
  const src = liveInput?.sourceName;
  const [frame, setFrame] = useState(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!src) return;
    setFrame(null);
    setConnected(false);
    window.cue.liveInput.previewStart(src);
    const offPrev = window.cue.on('liveinput:preview', (p) => {
      if (p?.sourceName === src) { setFrame(p.dataUrl); setConnected(true); }
    });
    const offStat = window.cue.on('liveinput:status', (p) => {
      if (p?.sourceName === src) setConnected(!!p.connected);
    });
    return () => { offPrev(); offStat(); window.cue.liveInput.previewStop(src); };
  }, [src]);
  // Rendered inside the scaled 1920×1080 monitor canvas — px values are native-scale.
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000' }}>
      {frame && <img src={frame} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />}
      <div style={{ position: 'absolute', top: 32, left: 32, display: 'flex', alignItems: 'center', gap: 16, padding: '12px 22px', background: 'rgba(0,0,0,0.55)', borderRadius: 10 }}>
        <span style={{ width: 16, height: 16, borderRadius: '50%', background: connected ? '#4ae176' : '#8c909f' }} />
        <span style={{ fontSize: 30, fontWeight: 600, color: '#e2e2e8', letterSpacing: '0.04em' }}>
          {liveInput?.name || src || 'Live Input'}
        </span>
      </div>
      {!frame && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#424754', fontSize: 40, fontWeight: 600, letterSpacing: '0.12em' }}>
          {src ? 'CONNECTING…' : 'NO SOURCE'}
        </div>
      )}
    </div>
  );
}

// What the selected output channel shows while LOGO is up — mirrors the templates:
// fullscreen draws the channel's logo (its own override, else the global logo) on
// black with the Logo-settings fit; a lower third shows a logo ONLY when the channel
// has its own override (otherwise its band is simply empty). Without this the live
// monitor kept the last slide, so pressing Logo looked like it did nothing.
function LogoMonitor({ logo, isLT }) {
  const path = logo?.path && (!isLT || logo.fromOverride) ? logo.path : null;
  const fit = logo?.scale === 'contain' ? 'contain' : 'cover';
  const isVideo = path && /\.(mp4|webm|mov|m4v|avi)$/i.test(path);
  return (
    <div
      className="absolute inset-0"
      style={isLT && !path
        ? { backgroundImage: 'repeating-conic-gradient(#1a1a1a 0% 25%, #222 0% 50%)', backgroundSize: '20px 20px' }
        : { background: '#000' }}
    >
      {path ? (
        isVideo
          ? <video src={mediaUrl(path)} autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: fit }} />
          : <img src={mediaUrl(path)} alt="Logo" style={{ width: '100%', height: '100%', objectFit: fit }} />
      ) : logo && (
        <div className="absolute inset-0 flex items-center justify-center px-lg text-center">
          {isLT ? (
            <div className="space-y-xs">
              <p className="text-[14px] font-semibold text-on-surface">Logo is on.</p>
              <p className="text-[13px] text-on-surface-variant">This lower third has no logo</p>
            </div>
          ) : (
            <div className="space-y-xs">
              <p className="text-[14px] font-semibold text-on-surface">Logo is on.</p>
              <p className="text-[13px] text-on-surface-variant">No logo set, so screens are black</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MonitorFrame({ item, slideIdx, getSlides, emptyLabel, isLive, contentScale = 1, textFit = 'auto', backgroundPath, themeStyle = null, displayMode, channelTemplate, stageChannelId, ltFontScale = 1, transport, overlay, hideProgram, logo = null, ltPage = 0, ltPageDefaults = null }) {
  const wrapRef = useRef(null);
  const footerRef = useRef(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    if (!wrapRef.current) return;
    const update = () => { if (wrapRef.current) setScale(wrapRef.current.offsetWidth / NATIVE_W); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const slides = getSlides(item ?? null);
  const slide  = item ? slides[slideIdx] : null;
  // A baked base style wins; otherwise inherit the effective theme (keeping inline
  // runs), so the monitor matches audience output. Mirrors OperatorView.buildPayload.
  const sectionStyle = safeParse(slide?.style_json, null);
  const style  = themeStyle ? mergeSlideStyle(sectionStyle, themeStyle) : sectionStyle;
  const isLT   = channelTemplate === 'lowerthird';
  const isStage = channelTemplate === 'stage';
  const isPresentation = item?.item_type === 'presentation';
  const isLiveInput = item?.item_type === 'live-input';
  // A presentation on a LOWER-THIRD monitor shows the slide's derived text in the LT
  // bar (same resolver as the payload → lowerthird.js), never the full-frame canvas.
  // Same resolver + page as the payload (OperatorView.buildPayload): the live monitor shows the
  // page on air, the preview monitor page 1.
  const presLt = (() => {
    if (!(isPresentation && isLT && slide)) return null;
    const r = resolveLtPages(slide, item?.presentation, ltPageDefaults);
    const count = Math.max(1, r.pages.length);
    const page = Math.min(Math.max(0, ltPage | 0), count - 1);
    return { mode: r.mode, title: r.title, lines: r.pages[page]?.lines || [], count, page };
  })();

  // Attribution line — scripture slides carry "Book c:v (VERSION)", songs use the
  // song copyright. Scripture sits bottom-right; everything else stays centred.
  const copyrightText  = slide ? (slide.copyright ?? item?.song?.copyright ?? null) : null;
  const copyrightRight = item?.item_type === 'scripture';
  const copyrightStyle = slide?._refStyle ?? null; // scripture reference style

  // The monitor renders the slide from the payload (no screen-capture). In the
  // live 'cleared' state the audience output keeps the background but hides the
  // text, so we mirror that by suppressing the text block. A graphics-only
  // lower-third channel (hideProgram) likewise never shows the song lyric band.
  const hideText = (isLive && displayMode === 'cleared') || hideProgram;

  // The lower third resolves its own style (fullscreen look + `lt` overrides) so the
  // monitor matches output/lowerthird.js exactly; fullscreen is unchanged.
  const s = isLT ? resolveLtStyle(style) : style;
  const ltAccentCss = isLT ? accentRuleStyle(s?.accent) : null;

  // Match the output templates' default shadow exactly
  const shadow    = s?.textShadow;
  const shadowCss = shadow
    ? (shadow.enabled ? `${shadow.x ?? 0}px ${shadow.y ?? 2}px ${shadow.blur ?? 16}px ${shadow.color ?? '#000'}` : 'none')
    : (isLT ? '0 2px 8px rgba(0,0,0,0.6)' : '0 2px 16px rgba(0,0,0,0.8), 0 0 40px rgba(0,0,0,0.6)');
  const stroke = s?.textStroke;

  // Text styles at native 1920×1080 resolution — no scaling needed, CSS transform handles it.
  // Lower-third lyric size mirrors output/lowerthird.js exactly: base = authored size or
  // the FULLSCREEN default (72px), then × the global L3 font scale. Fullscreen is unscaled.
  const ltScale = isLT ? (Number(ltFontScale) > 0 ? Number(ltFontScale) : 1) : 1;
  // Lower-third max-lines shrink (approx by authored line count; mirrors output auto-fit).
  const ltMax = isLT ? (Number(style?.lt?.maxLines) || 0) : 0;
  const ltLineCount = (presLt ? presLt.lines.length + (presLt.title ? 1 : 0) : ((slide?.content || '').split('\n').filter((l) => l.trim()).length)) || 1;
  const ltShrink = (ltMax > 0 && !slide?.splitVerses && ltLineCount > ltMax) ? (ltMax / ltLineCount) : 1;
  const baseFontPx = (isLT ? (Number(s?.fontSize) || 72) * ltScale : (s?.fontSize ?? 72)) * ltShrink;
  const textStyle = {
    fontFamily:       s?.fontFamily || 'Inter',
    fontSize:         baseFontPx + 'px',
    textAlign:        s?.align || 'center',
    fontWeight:       s?.bold ? 700 : 400,
    fontStyle:        s?.italic ? 'italic' : 'normal',
    textDecoration:   buildDecorationCss(s),
    textTransform:    s?.uppercase ? 'uppercase' : 'none',
    color:            s?.color || '#ffffff',
    lineHeight:       s?.lineSpacing ? String(s.lineSpacing) : (isLT ? '1.2' : '1.25'),
    letterSpacing:    s?.letterSpacing ? `${s.letterSpacing}em` : undefined,
    textShadow:       shadowCss,
    WebkitTextStroke: (stroke?.enabled) ? `${stroke.width ?? 2}px ${stroke.color ?? '#000'}` : undefined,
    whiteSpace:       'pre-wrap',
    wordBreak:        'break-word',
    width:            '100%',
  };

  return (
    <div
      ref={wrapRef}
      role="group"
      aria-label={isLive ? 'Live' : 'Preview'}
      className={`w-full aspect-video relative overflow-hidden shrink-0 bg-black ${
        !item ? 'monitor-idle' : isLive ? 'monitor-live' : 'monitor-preview'
      }`}
    >
      {/* Scaled 1920×1080 canvas — pixel-accurate match of the output template */}
      {isLive && displayMode === 'logo' && !isStage ? (
        <LogoMonitor logo={logo} isLT={isLT} />
      ) : slide ? (
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
          <div style={{ width: NATIVE_W, height: NATIVE_H, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'relative' }}>
                {isLiveInput && !isStage ? (
                  <LiveInputMonitor liveInput={slide.liveInput || item.liveInput} />
                ) : (isPresentation && !isLT) ? (
                  <PresentationCanvas
                    elements={slide.elements}
                    backgroundPath={slide.background_path || backgroundPath}
                    hideText={hideText}
                    contentScale={contentScale}
                  />
                ) : isStage ? (
                  <StageMonitor
                    slide={slide}
                    item={item}
                    slides={slides}
                    slideIdx={slideIdx}
                    copyrightText={copyrightText}
                    copyrightRight={copyrightRight}
                    transport={transport}
                    hideText={hideText}
                    channelId={stageChannelId}
                  />
                ) : (
                <>
                {/* Background */}
                {isLT ? (
                  <div style={{
                    position: 'absolute', inset: 0,
                    backgroundImage: 'repeating-conic-gradient(#1a1a1a 0% 25%, #222 0% 50%)',
                    backgroundSize: '20px 20px',
                  }} />
                ) : backgroundPath ? (
                  <div style={{ position: 'absolute', inset: 0 }}>
                    {/\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(backgroundPath)
                      ? (transport?.active
                        ? <SyncedVideo src={mediaUrl(backgroundPath)} transport={transport} loop={item?.item_type === 'media' && !!item?.media_loop} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        : <BgVideo src={mediaUrl(backgroundPath)} speed={style?.bgSpeed} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />)
                      : /\.(mp3|wav|aac|flac|ogg|m4a)$/i.test(backgroundPath)
                      ? <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span className="material-symbols-outlined" style={{ fontSize: 220, color: '#4ae176' }}>volume_up</span>
                        </div>
                      : <img src={mediaUrl(backgroundPath)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />}
                  </div>
                ) : style?.bgCss ? (
                  // Theme CSS gradient/solid background (no media asset) — matches fullscreen.js setBackground
                  <div style={{ position: 'absolute', inset: 0, background: style.bgCss }} />
                ) : null}

                {/* Theme treatment stack (scrim, vignette, grain, grade) — matches
                    fullscreen.js #scrim. No z-index so the grade blends with the bg. */}
                {!isLT ? <TreatmentOverlays style={style} /> : null}

                {/* Content */}
                {!hideText && (isLT && presLt && !presLt.lines.length && !presLt.title ? (
                  <div className="absolute inset-0 flex items-end justify-center" style={{ paddingBottom: 40 }}>
                    <span style={{ fontSize: 32, color: 'rgba(255,255,255,0.45)' }}>No lower-third text for this slide</span>
                  </div>
                ) : isLT ? (
                  // Lower third: bottom-anchored, matches lowerthird.html exactly
                  <div style={{
                    position: 'absolute', bottom: 0, left: 0, right: 0,
                    padding: '24px 60px 32px',
                    background: buildBarBg(s?.ltBar),
                    minHeight: 160,
                    display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
                  }}>
                    {slide.splitVerses ? (
                      <SplitVerses verses={slide.splitVerses} baseStyle={textStyle} maxFontPx={baseFontPx} maxHeightPx={Math.round(NATIVE_H * 0.6)} runs={s?.runs} scale={ltScale} attrColor={copyrightStyle?.color} />
                    ) : presLt ? (
                      // Title (if any) as a bolder first line, like lowerthird.js.
                      <div style={{ ...textStyle, whiteSpace: 'nowrap' }}>
                        {presLt.title ? <div style={{ fontWeight: 700 }}>{presLt.title}</div> : null}
                        {presLt.lines.map((l, i) => <div key={i}>{l}</div>)}
                      </div>
                    ) : (
                      <p style={textStyle} dangerouslySetInnerHTML={{ __html: renderWithRuns(slide.content, s?.runs, ltScale) }} />
                    )}
                    {ltAccentCss && !slide.splitVerses && <div style={ltAccentCss} />}
                    {copyrightText && !slide.splitVerses && (
                      <div style={{ fontSize: 18, color: 'rgba(255,255,255,0.7)', marginTop: 4, ...copyrightCss(copyrightStyle, copyrightRight ? 'right' : 'left', false), paddingLeft: undefined, paddingRight: undefined }}>
                        {copyrightText}
                      </div>
                    )}
                  </div>
                ) : (() => {
                  const tb = style?.textBox || { x: 5, y: 5, w: 90, h: 90 };
                  return (
                    <div style={{
                      position: 'absolute',
                      left: `${tb.x}%`, top: `${tb.y}%`,
                      width: `${tb.w}%`, height: `${tb.h}%`,
                      display: 'flex', flexDirection: 'column',
                      justifyContent: style?.verticalAlign === 'top'    ? 'flex-start'
                                    : style?.verticalAlign === 'bottom' ? 'flex-end'
                                    : 'center',
                      overflow: 'hidden',
                      boxSizing: 'border-box',
                      // Frosted glass panel (treatment.glass) supersedes plain boxFill.
                      ...(glassBoxStyle(style, 1) || buildBoxFillCss(style?.boxFill)),
                    }}>
                      {slide.splitVerses ? (
                        <SplitVerses verses={slide.splitVerses} baseStyle={textStyle} maxFontPx={textFit === 'auto' ? AUTO_MAX : Math.round(baseFontPx * contentScale)} maxHeightPx={Math.round((tb.h / 100) * NATIVE_H)} runs={style?.runs} emBase={baseFontPx} scale={1} attrColor={copyrightStyle?.color} />
                      ) : (
                        <FittedText
                          html={renderTextContent(slide.content, style?.runs, style, 1, baseFontPx)}
                          style={{ ...textStyle, fontSize: undefined }}
                          basePx={baseFontPx} scale={contentScale} fit={textFit}
                          footerRef={copyrightStyle?.pos ? null : footerRef} verticalAlign={style?.verticalAlign}
                        />
                      )}
                    </div>
                  );
                })())}

                {/* Attribution / copyright — matches fullscreen.css #copyright */}
                {!hideText && !isLT && copyrightText && !slide.splitVerses && (
                  <div ref={footerRef} style={{
                    position: 'absolute', bottom: 40, left: 0, right: 0,
                    color: 'rgba(255,255,255,0.7)', fontSize: 20,
                    textShadow: '0 1px 6px rgba(0,0,0,0.8)', zIndex: 2,
                    ...copyrightCss(copyrightStyle, copyrightRight ? 'right' : 'center'),
                  }}>
                    {copyrightText}
                  </div>
                )}
                </>
                )}
          </div>
        </div>
      ) : (
        // No content selected
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-label-sm font-label-sm text-on-surface-variant/80">
            {emptyLabel}
          </span>
        </div>
      )}

      {/* Broadcast-graphics overlay — independent of the program slide; rides on top
          of any program output (fullscreen + lower-third), mirroring the real windows. */}
      {overlay && (
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
          <div style={{ width: NATIVE_W, height: NATIVE_H, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'relative' }}>
            <GraphicsOverlayLayer overlay={overlay} />
          </div>
        </div>
      )}

      {/* Lower-third page of a presentation slide ("2/3") — Next steps through these first. */}
      {presLt && presLt.count > 1 && (
        <span className="absolute top-xs left-xs z-10 px-sm py-[2px] text-label-sm font-label-sm rounded bg-surface-container-high text-on-surface tabular-nums"
          title="Lower-third page">
          {presLt.page + 1}/{presLt.count}
        </span>
      )}
    </div>
  );
}


// One button that names how the words are sized now; the other two ways are in its menu.
function TextFitButton({ fit, disabled }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const now = TEXT_FITS.find((f) => f.id === fit) || TEXT_FITS[0];
  return (
    <>
      <button ref={ref} disabled={disabled} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Text size: ${now.label}`}
        title={disabled ? 'Full-screen outputs only' : `${now.label} on every full-screen output`}
        className="btn btn-xs btn-toggle btn-toggle-outline">
        <Icon name={now.icon} size={14} /><span className="max-[1240px]:hidden">{now.label}</span><Icon name="arrow_drop_down" size={16} />
      </button>
      <AnchoredMenu open={open} anchorRef={ref} onClose={() => setOpen(false)} align="right"
        className="w-44 py-xs rounded-lg bg-surface-container-high border border-outline-variant/40">
        {TEXT_FITS.map((f) => (
          <button key={f.id} role="menuitemradio" aria-checked={f.id === now.id}
            onClick={() => { setOpen(false); window.cue.output.setTextFit(f.id); }}
            className={`w-full h-8 px-md flex items-center gap-sm text-[13px] text-left cursor-pointer hover:bg-surface-variant ${f.id === now.id ? 'text-on-surface font-semibold' : 'text-on-surface-variant'}`}>
            <Icon name={f.icon} size={16} />{f.label}
            {f.id === now.id && <span className="ml-auto text-primary"><Icon name="check" size={16} /></span>}
          </button>
        ))}
      </AnchoredMenu>
    </>
  );
}

// The output buttons. However many outputs there are, they stay on one line and scroll
// sideways; a faded edge shows there are more that way.
function OutputStrip({ selected, children }) {
  const ref = useRef(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    ref.current.children[selected]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
  }, [selected, children.length]);
  return (
    <div
      ref={ref}
      onScroll={measure}
      onWheel={(e) => { if (!e.deltaX) ref.current.scrollLeft += e.deltaY; }} // a plain mouse wheel
      className="no-scrollbar flex items-center gap-xs flex-1 min-w-0 h-full overflow-x-auto scroll-px-6"
      style={{ maskImage: more.left || more.right
        ? `linear-gradient(to right, ${more.left ? 'transparent, #000 24px' : '#000'}, ${more.right ? '#000 calc(100% - 24px), transparent' : '#000'})` : undefined }}
    >
      {children}
    </div>
  );
}

export default function PreviewLivePanel({
  previewItem, liveItem, previewSlideIdx, liveSlideIdx, liveLtPage = 0, ltPageDefaults = null,
  previewFollowsLive = false,
  spaceHint = null,
  previewSettings = null,
  displayMode, getSlides, previewBgPath, liveBgPath,
  previewThemeStyle = null, liveThemeStyle = null,
  onSelectPreviewSlide, onGoAtPreviewSlide, onSelectLiveSlide,
  channelTemplate,
  ltFontScale = 1, textFit = 'auto',
  allChannels = [], liveChannelIdx = 0, onSetLiveChannelIdx,
  onToggleLoop,
  jumpKeys = null,
  jumpArmed = false,
  onToggleJumpArmed,
  bareArmed = true,
  onToggleBareArmed,
  onShowShortcuts,
}) {
  const previewSlides = previewItem ? getSlides(previewItem) : [];
  const liveSlides    = liveItem    ? getSlides(liveItem)    : [];

  const selectedChannel  = allChannels[liveChannelIdx] ?? allChannels[0] ?? null;

  // Resolve the selected channel's logo while LOGO is up (same rule as main's
  // resolveLogo: the channel's own override asset, else the global logo).
  const [liveLogo, setLiveLogo] = useState(null);
  useEffect(() => {
    if (displayMode !== 'logo') return undefined;
    let alive = true;
    (async () => {
      try {
        const scale = (await window.cue.settings.get('logo_scale_mode')) || 'cover';
        let asset = null, fromOverride = false;
        if (selectedChannel?.logo_override_id) {
          asset = await window.cue.media.get(selectedChannel.logo_override_id).catch(() => null);
          fromOverride = !!asset;
        }
        if (!asset) {
          const gid = await window.cue.settings.get('global_logo_id');
          asset = gid ? await window.cue.media.get(Number(gid)).catch(() => null) : null;
        }
        if (alive) setLiveLogo({ path: asset?.path || null, fromOverride, scale });
      } catch { if (alive) setLiveLogo({ path: null, fromOverride: false, scale: 'cover' }); }
    })();
    return () => { alive = false; };
  }, [displayMode, selectedChannel?.id, selectedChannel?.logo_override_id]);
  const selectedTemplate = selectedChannel?.template ?? channelTemplate;
  const multiChannel = allChannels.length > 1;
  // The monitors show the words at the size the viewed screen shows them.
  const contentScale = textFit === 'fixed' ? (selectedChannel?.content_font_scale ?? 100) / 100 : 1;

  // Foreground media transport — shown when a video/audio clip is live. A YouTube
  // cue becomes an ordinary local video once downloaded, so it shares these controls.
  const liveMediaType = liveItem?.item_type === 'media' ? liveItem.asset?.type
    : (liveItem?.item_type === 'youtube' && liveItem.youtube?.status === 'ready') ? 'video'
    : null;
  const liveMediaPath = liveItem?.item_type === 'media' ? liveItem.asset?.path
    : liveItem?.item_type === 'youtube' ? (liveItem.youtube?.status === 'ready' ? liveItem.youtube.path : null)
    : null;
  const liveMediaName = liveItem?.asset?.filename || liveItem?.youtube?.title || '';
  const showTransport = liveMediaType === 'video' || liveMediaType === 'audio';

  // Shared transport state (start/pause/loop/mute) from the main process.
  const [transport, setTransport] = useState(null);
  useEffect(() => {
    let active = true;
    window.cue.output.getState?.().then((s) => { if (active && s?.transport) setTransport(s.transport); });
    const off = window.cue.on('output:media-transport', (t) => setTransport(t));
    return () => { active = false; off(); };
  }, []);

  // Live broadcast-graphics overlay (shown on a lower-third live monitor).
  const [overlay, setOverlay] = useState(null);
  useEffect(() => {
    let active = true;
    window.cue.output.overlay?.get?.().then((o) => { if (active && o) setOverlay(o); });
    const off = window.cue.on('output:overlay-changed', (o) => setOverlay(o));
    return () => { active = false; off(); };
  }, []);

  // Each overlay slot now holds one occupant per destination kind ({ screen, ndi }).
  // Pick the occupant for this monitor's kind so it matches exactly what that output
  // shows (a graphic targeted Online won't appear on an In-Room monitor, and a
  // different one can run on each).
  const selKind = selectedChannel?.type === 'ndi' ? 'ndi' : 'screen';
  const pick = (slot) => (slot ? slot[selKind] : null);
  // The overlay rides on top of any program output (fullscreen + lower-third), not stage.
  // A channel with graphics turned off (Lyrics Only) shows no overlay on its monitor.
  const hideGraphics = selectedChannel?.show_graphics === 0;
  const monitorOverlay = (selectedTemplate !== 'stage' && overlay && !hideGraphics)
    ? { nameTitle: pick(overlay.nameTitle), ticker: pick(overlay.ticker), custom: pick(overlay.custom), countdown: pick(overlay.countdown) }
    : null;
  // Graphics-only lower-third channel → don't render the song lyric band on the monitor.
  const hideProgram = selectedTemplate === 'lowerthird' && selectedChannel?.show_program === 0;

  const isPaused = transport?.pausedAt != null;
  const isMuted  = !!transport?.muted;
  // Live transport is the source of truth (reflects a loop toggle instantly); fall
  // back to the item's persisted media_loop before the first transport arrives.
  const loopOn   = transport ? !!transport.loop : !!liveItem?.media_loop;

  const mediaDuration = useMediaDuration(liveMediaPath, liveMediaType);

  // Advance the scrubber/readout ~4×/s while playing.
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!showTransport || isPaused) return;
    const id = setInterval(() => forceTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [showTransport, isPaused]);

  const [scrub, setScrub] = useState(null); // non-null while dragging the timeline
  const position = scrub != null ? scrub : transportPosition(transport, mediaDuration);

  // Commit the scrub on a window-level pointer release. A range thumb drag very
  // often ends with the pointer OUTSIDE the input, so the input's own onMouseUp
  // never fires and `scrub` would otherwise stay stuck — pinning the scrubber to the
  // dragged value and making it ignore transport changes (e.g. Restart → 0).
  useEffect(() => {
    if (scrub == null) return;
    const commit = () => setScrub(null);
    window.addEventListener('pointerup', commit);
    window.addEventListener('pointercancel', commit);
    return () => {
      window.removeEventListener('pointerup', commit);
      window.removeEventListener('pointercancel', commit);
    };
  }, [scrub]);

  function handleTogglePlayPause() { window.cue.output.media?.control(isPaused ? 'play' : 'pause'); }
  function handleRestart()         { setScrub(null); window.cue.output.media?.control('restart'); }
  function handleMute()            { window.cue.output.media?.setMuted(!isMuted); }
  function handleScrub(e)          { const v = Number(e.target.value); setScrub(v); window.cue.output.media?.seek(v); }
  function handleScrubCommit()     { setScrub(null); }
  function handleRate(e)           { window.cue.output.media?.setRate(Number(e.target.value)); }
  const playRate = transport?.rate || 1;

  // Short name of an item for the slide-list header rows.
  const itemName = itemDisplayName;
  // Both columns get a header row of the SAME fixed height above their slide list,
  // so the preview and live lists always start level.
  const ROW = 'flex items-center gap-xs h-7 w-full min-w-0 flex-shrink-0';

  return (
    <div className="flex flex-col h-full gap-gutter">
      {/* Monitors row */}
      <div className="flex flex-1 gap-gutter min-h-0">

        {/* PREVIEW column */}
        <div className="flex-1 min-w-0 flex flex-col gap-sm min-h-0">
          <MonitorFrame
            item={previewItem}
            slideIdx={previewSlideIdx}
            getSlides={getSlides}
            emptyLabel="Nothing in preview"
            isLive={false}
            backgroundPath={previewBgPath}
            themeStyle={previewThemeStyle}
            channelTemplate={channelTemplate}
            stageChannelId={selectedChannel?.id}
            ltFontScale={ltFontScale}
            contentScale={contentScale}
            textFit={textFit}
            ltPage={0}
            ltPageDefaults={ltPageDefaults}
          />
          {/* Preview = the live item: ↓/↑ auto-GO, so the same keys that step preview
              now change what the audience sees. Say so in red (audit S4) — the row
              keeps its fixed height so both slide lists still start level. Only for
              multi-slide items: on a single slide the arrows just move preview on. */}
          {previewFollowsLive && previewSlides.length > 1 ? (
            <div className={`${ROW} px-sm rounded bg-[#611a1f]`}>
              <span aria-hidden="true" className="w-[6px] h-[6px] rounded-full bg-white shrink-0" />
              <span className="text-[12px] font-semibold text-white truncate min-w-0">Following live · ↓↑ change the screen</span>
              <span className="ml-auto shrink-0 text-[12px] text-on-surface-variant tabular-nums">
                {previewSlideIdx + 1} / {previewSlides.length}
              </span>
            </div>
          ) : (
          <div className={ROW}>
            <span className="text-[13px] font-semibold text-on-surface truncate min-w-0" title={itemName(previewItem)}>{itemName(previewItem)}</span>
            {previewSlides.length > 1 && (
              <span className="ml-auto shrink-0 text-[12px] text-on-surface-variant tabular-nums" title="Double-click a slide to send it live">
                {previewSlideIdx + 1} / {previewSlides.length}
              </span>
            )}
          </div>
          )}
          <div className="flex-1 overflow-y-auto pr-xs">
            {previewSlides.length > 0 ? (
              <SlideList
                slides={previewSlides}
                activeIdx={previewSlideIdx}
                onSelect={onSelectPreviewSlide}
                onDoubleClick={onGoAtPreviewSlide}
                variant="preview"
              />
            ) : null}
          </div>
          {/* Settings for the item in preview (audit H1), at the foot of the column so
              both slide lists still start level. */}
          {previewSettings}
        </div>

        {/* LIVE column */}
        <div className="flex-1 min-w-0 flex flex-col gap-sm min-h-0">
          <MonitorFrame
            item={liveItem}
            slideIdx={liveSlideIdx}
            getSlides={getSlides}
            emptyLabel="Nothing live"
            isLive={true}
            backgroundPath={liveBgPath}
            themeStyle={liveThemeStyle}
            displayMode={displayMode}
            logo={liveLogo}
            channelTemplate={selectedTemplate}
            stageChannelId={selectedChannel?.id}
            ltFontScale={ltFontScale}
            contentScale={contentScale}
            textFit={textFit}
            transport={transport}
            overlay={monitorOverlay}
            hideProgram={hideProgram}
            ltPage={liveLtPage}
            ltPageDefaults={ltPageDefaults}
          />

          {/* Foreground media transport */}
          {showTransport && (
            <div className="flex flex-col gap-xs flex-shrink-0">
              <div className="flex items-center gap-xs">
                <span className="material-symbols-outlined text-[14px] text-tertiary shrink-0" style={{ fontVariationSettings: "'FILL' 1" }}>
                  {liveMediaType === 'audio' ? 'volume_up' : 'movie'}
                </span>
                <span className="text-[11px] font-mono text-on-surface-variant truncate flex-1 min-w-0">
                  {liveMediaName}
                </span>
                <span className="text-[11px] font-mono text-on-surface-variant tabular-nums shrink-0">
                  {fmtClock(position)} / {mediaDuration ? fmtClock(mediaDuration) : '--:--'}
                </span>
              </div>
              <div className="flex items-center gap-xs">
                <input
                  type="range"
                  min={0}
                  max={mediaDuration || 0}
                  step="0.05"
                  value={Math.min(position, mediaDuration || 0)}
                  onChange={handleScrub}
                  onMouseUp={handleScrubCommit}
                  onTouchEnd={handleScrubCommit}
                  disabled={!mediaDuration}
                  title="Scrub"
                  className="flex-1 h-1 accent-primary cursor-pointer disabled:opacity-40 disabled:cursor-default"
                />
                <button
                  onClick={handleMute}
                  title={isMuted ? 'Unmute program audio' : 'Mute program audio'}
                  className={`btn-icon btn-icon-sm btn-icon-outline w-7 ${isMuted ? '!text-error' : ''}`}
                >
                  <span className="material-symbols-outlined text-[14px]">{isMuted ? 'volume_off' : 'volume_up'}</span>
                </button>
                <button
                  onClick={() => onToggleLoop?.()}
                  title={loopOn ? 'Looping. Click to stop at the end.' : 'Loop this clip'}
                  className={`btn-icon btn-icon-sm btn-icon-outline w-7 ${loopOn ? 'is-on' : ''}`}
                >
                  <span className="material-symbols-outlined text-[14px]">repeat</span>
                </button>
                <button
                  onClick={handleTogglePlayPause}
                  title={isPaused ? 'Play' : 'Pause'}
                  className="btn-icon btn-icon-sm btn-icon-outline w-7"
                >
                  <span className="material-symbols-outlined text-[14px]">{isPaused ? 'play_arrow' : 'pause'}</span>
                </button>
                <button
                  onClick={handleRestart}
                  title="Restart"
                  className="btn-icon btn-icon-sm btn-icon-outline w-7"
                >
                  <span className="material-symbols-outlined text-[14px]">restart_alt</span>
                </button>
                <select
                  value={playRate}
                  onChange={handleRate}
                  title="Playback speed"
                  className={`h-6 rounded border bg-surface-container text-[11px] font-mono tabular-nums px-xs outline-none cursor-pointer shrink-0 transition-colors ${
                    playRate !== 1
                      ? 'border-primary/50 text-primary'
                      : 'border-outline-variant/30 text-on-surface-variant hover:border-primary/50'
                  }`}
                >
                  {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                    <option key={r} value={r}>{r}×</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Monitor switches (scrollable, left) + Hotkeys/Jump arm toggles (fixed, right) */}
          {(
            <div className={ROW}>
              {!multiChannel && (
                <span className="text-[13px] font-semibold text-on-surface truncate min-w-0" title={itemName(liveItem)}>{itemName(liveItem)}</span>
              )}
              {multiChannel && (
                <OutputStrip selected={liveChannelIdx}>
                  {allChannels.map((ch, idx) => {
                    const isSelected = idx === liveChannelIdx;
                    const isNdi = ch.type === 'ndi';
                    return (
                      <button
                        key={ch.id}
                        onClick={() => onSetLiveChannelIdx?.(idx)}
                        title={`View ${ch.name}`}
                        className={`btn btn-xs btn-toggle btn-toggle-outline flex-shrink-0 ${isSelected ? 'is-on' : ''}`}
                      >
                        {isNdi && (
                          <span className={`w-[5px] h-[5px] rounded-full flex-shrink-0 ${isSelected ? 'bg-tertiary' : 'bg-outline-variant'}`} />
                        )}
                        {!isNdi && (
                          <span className="material-symbols-outlined text-[11px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                            monitor
                          </span>
                        )}
                        <span className="truncate max-w-[80px]">{ch.name}</span>
                        {isNdi && (
                          <span className={`text-[11px] ${isSelected ? 'text-white/85' : 'text-on-surface-variant'}`}>NDI</span>
                        )}
                      </button>
                    );
                  })}
                </OutputStrip>
              )}
              <div className="flex items-center gap-xs shrink-0 ml-auto">
                <TextFitButton fit={textFit} disabled={selectedTemplate !== 'fullscreen'} />
                {onToggleBareArmed && (
                  <button
                    onClick={onToggleBareArmed}
                    title={bareArmed ? 'G sends, Esc clears' : `Use ${MOD_GO} to send, ${MOD_CLEAR} to clear`}
                    className={`btn btn-xs btn-toggle btn-toggle-outline ${bareArmed ? 'is-on-go' : ''}`}
                  >
                    <span className="material-symbols-outlined text-[14px]">bolt</span>
                    Hotkeys {bareArmed ? 'on' : 'off'}
                  </button>
                )}
                {onToggleJumpArmed && (
                  <button
                    onClick={onToggleJumpArmed}
                    title={'Q, W, E… jump to a live slide'}
                    className={`btn btn-xs btn-toggle btn-toggle-outline ${jumpArmed ? 'is-on-go' : ''}`}
                  >
                    <span className="material-symbols-outlined text-[14px]">keyboard</span>
                    Jump {jumpArmed ? 'on' : 'off'}
                  </button>
                )}
                {onShowShortcuts && (
                  <button
                    onClick={onShowShortcuts}
                    title="All keyboard shortcuts (?)"
                    aria-label="Keyboard shortcuts"
                    className="btn-icon btn-icon-sm"
                  >
                    <span className="material-symbols-outlined text-[16px]">help</span>
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="flex-1 overflow-y-auto pr-xs">
            {liveSlides.length > 0 ? (
              <SlideList
                slides={liveSlides}
                activeIdx={liveSlideIdx}
                onSelect={onSelectLiveSlide}
                variant="live"
                jumpKeys={jumpKeys}
              />
            ) : null}
          </div>
          {/* What the next Space does from the last slide (audit S3). A stop (video,
              YouTube, live input) reads in the GO colour: that item needs GO. */}
          {spaceHint && (
            <div
              data-testid="space-hint"
              title={spaceHint.text}
              className={`shrink-0 flex items-center gap-xs h-6 px-xs text-[12px] min-w-0 ${spaceHint.tone === 'stop' ? 'text-tertiary' : 'text-on-surface-variant'}`}
            >
              <span className="material-symbols-outlined text-[14px] shrink-0">{spaceHint.tone === 'stop' ? 'front_hand' : spaceHint.tone === 'end' ? 'last_page' : 'keyboard_tab'}</span>
              <span className="truncate min-w-0">{spaceHint.text}</span>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
