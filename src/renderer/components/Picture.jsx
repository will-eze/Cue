import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../output/motion-shaders.js';
import '../../output/motion-bg.js';
import { mediaUrl, pictureUrl } from '../utils/mediaUrl';

export const isMotion = (path) => window.CueMotion.isMotion(path);

// A motion background from its settings, drawn by the same code as the screens. still: one frame (grids).
export function Motion({ settings, still = false, width = 960, fps = 30, style, className }) {
  const host = useRef(null), motion = useRef(null);
  useLayoutEffect(() => {
    motion.current = window.CueMotion.mount(host.current, settings, { still, width, height: Math.round(width * 9 / 16), fps });
    return () => motion.current.destroy();
  }, [still, width, fps]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = JSON.stringify(settings);
  useEffect(() => { motion.current.update(settings); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={host} className={className} style={{ position: /\babsolute\b/.test(className) ? undefined : 'relative', overflow: 'hidden', ...style }} />;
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

// Any still-picture file on a monitor or preview: a photo, or a motion background.
export default function Picture({ path, style, className, alt = '', still = false, width = 960, fps = 30, onError }) {
  const settings = useMotionFile(path);
  if (!isMotion(path)) return <img src={pictureUrl(path)} style={style} className={className} alt={alt} onError={onError} />;
  return settings ? <Motion settings={settings} still={still} width={width} fps={fps} style={style} className={className} /> : <div style={style} className={className} />;
}
