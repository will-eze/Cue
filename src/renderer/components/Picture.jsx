import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import '../../output/motion-layers.js';
import '../../output/motion-bg.js';
import { mediaUrl, pictureUrl, thumbUrl } from '../utils/mediaUrl';
import { snap as still, lost } from '../utils/motionStills';

const VIDEO = /\.(mp4|webm|mov|m4v|avi|mkv)$/i;
const stills = new Map(); // clip -> its picture, a small JPEG

export const isMotion = (path) => window.CueMotion.isMotion(path);

// A motion background from its settings, drawn by the same code as the screens. still: one frame (grids).
export function Motion({ settings, still = false, width, fps = 30, style, className }) {
  const host = useRef(null), motion = useRef(null);
  useLayoutEffect(() => {
    motion.current = window.CueMotion.mount(host.current, settings, { still, width, fps });
    return () => motion.current.destroy();
  }, [still, width, fps]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = JSON.stringify(settings);
  useEffect(() => { motion.current.update(settings); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className={className} style={{ position: /\babsolute\b/.test(className) ? undefined : 'relative', overflow: 'hidden', ...style }} />;
}

// The same for grids: a small image, not a canvas. moves: plays while the pointer or keyboard is on it.
export function MotionPicture({ settings, width = 320, moves = false, style, className }) {
  const key = JSON.stringify(settings), [on, setOn] = useState(false), [again, setAgain] = useState(0);
  const snap = useMemo(() => still(settings, width), [key, width, again]); // eslint-disable-line react-hooks/exhaustive-deps
  const [url, setUrl] = useState(snap.url);
  useEffect(() => { let here = true; setUrl(snap.url); snap.ready.then((u) => { if (here) setUrl(u); }); return () => { here = false; }; }, [snap]);
  return (
    <div className={className} onMouseEnter={moves ? () => setOn(true) : undefined} onMouseLeave={moves ? () => setOn(false) : undefined}
      style={{ position: /\babsolute\b/.test(className) ? undefined : 'relative', overflow: 'hidden', background: window.CueMotion.still(settings), ...style }}>
      {url && <img src={url} alt="" onError={() => { if (again < 2) { lost(snap.file); setAgain(again + 1); } }} className="absolute inset-0 w-full h-full object-cover" />}
      {on && <Motion settings={settings} width={width} className="absolute inset-0" />}
    </div>
  );
}

// Settings of a saved one, or null while they load.
export function useMotionFile(path) {
  const url = isMotion(path) ? mediaUrl(path) : null;
  const [settings, setSettings] = useState(() => (url && window.CueMotion.loaded(url)) || null);
  useEffect(() => {
    if (!url) { setSettings(null); return undefined; }
    let on = true;
    window.CueMotion.load(url).then((s) => { if (on) setSettings(s); });
    return () => { on = false; };
  }, [url]);
  return settings;
}

// One picture from a clip, a second in (many start on black). A playing video keeps a decoder, about 100 MB at 1080p.
function grab(path) {
  return new Promise((done, fail) => {
    const v = document.createElement('video');
    const end = (f, x) => { v.onseeked = v.onerror = v.onloadedmetadata = null; v.removeAttribute('src'); v.load(); f(x); };
    v.muted = true; v.crossOrigin = 'anonymous'; v.preload = 'auto';
    v.onerror = () => end(fail, v.error);
    v.onloadedmetadata = () => {
      window.cue.media.sawVideo(path, v.videoWidth, v.videoHeight).catch(() => {});
      v.currentTime = Math.min(1, (v.duration || 0) / 2) || 0;
    };
    v.onseeked = () => {
      const c = document.createElement('canvas'); c.width = Math.min(960, v.videoWidth); c.height = Math.round((c.width * v.videoHeight) / v.videoWidth);
      try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); end(done, c.toDataURL('image/jpeg', 0.85)); } catch (e) { end(fail, e); }
    };
    v.src = mediaUrl(path);
  });
}

function VideoStill({ path, style, className, alt }) {
  const [src, setSrc] = useState(() => stills.get(path) || null);
  useEffect(() => {
    let on = true;
    if (!stills.has(path)) setSrc(null);
    (stills.has(path) ? Promise.resolve(stills.get(path)) : grab(path)).then((s) => { stills.set(path, s); if (on) setSrc(s); }).catch(() => {});
    return () => { on = false; };
  }, [path]);
  return src ? <img src={src} style={style} className={className} alt={alt} /> : <div style={style} className={className} />;
}

// A photo or clip in a grid: its small saved thumbnail. Without one, the picture itself.
function Small({ path, ...rest }) {
  const [none, setNone] = useState(false);
  useEffect(() => setNone(false), [path]);
  if (!none) return <img src={thumbUrl(path)} decoding="async" onError={() => setNone(true)} {...rest} />;
  return VIDEO.test(path) ? <VideoStill path={path} {...rest} /> : <img src={pictureUrl(path)} {...rest} />;
}

// Any still-picture file on a monitor or preview: a photo, a motion background, or one frame of a video.
export default function Picture({ path, style, className, alt = '', still = false, width, fps = 30, onError }) {
  const settings = useMotionFile(path);
  if (still && width && !isMotion(path)) return <Small path={path} style={style} className={className} alt={alt} />;
  if (VIDEO.test(path)) return <VideoStill path={path} style={style} className={className} alt={alt} />;
  if (!isMotion(path)) return <img src={pictureUrl(path)} style={style} className={className} alt={alt} onError={onError} />;
  if (settings && still && width) return <MotionPicture settings={settings} width={width} style={style} className={className} />;
  return settings ? <Motion settings={settings} still={still} width={width} fps={fps} style={style} className={className} /> : <div style={style} className={className} />;
}
