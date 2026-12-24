import React, { useEffect, useRef } from 'react';
import '../../output/media-player.js';
import '../../output/stage-core.js';

// The stage display, drawn by the same code as the real window (output/stage-core.js), at whatever size
// its parent gives it. `payload` is what the window would be sent, `mode` the output's display mode.
// Timer, messages and schedule are the live ones. `live` = follow the live transport.
export default function StageFrame({ elements, payload = null, mode = 'content', transport = null, live = false }) {
  const hostRef = useRef(null);
  const stage = useRef(null);

  useEffect(() => {
    const st = window.CueStage.mount(hostRef.current, { synced: live });
    stage.current = st;
    const { stage: api } = window.cue.output;
    let on = true;
    const first = (get, use) => get().then((v) => { if (on && v) use(v); });
    first(api.getTimer, st.timer);
    first(api.getMessage, st.message);
    first(api.getSchedule, (scheduled) => st.schedule({ scheduled }));
    const offs = [window.cue.on('stage:timer', st.timer), window.cue.on('stage:message', st.message), window.cue.on('stage:schedule', st.schedule)];
    return () => { on = false; offs.forEach((off) => off()); st.destroy(); stage.current = null; };
  }, [live]);

  // By content, not identity: the operator rebuilds both on every render.
  const layoutKey = JSON.stringify(elements ?? null);
  useEffect(() => { if (elements) stage.current.layout(elements); }, [layoutKey, live]); // eslint-disable-line react-hooks/exhaustive-deps
  const payloadKey = JSON.stringify(payload);
  useEffect(() => {
    if (payload) stage.current.slide({ ...payload, transport });
    if (mode === 'logo') stage.current.slide({ type: 'logo' });
    else if (mode !== 'content') stage.current.slide({ type: 'clear' });
  }, [payloadKey, mode, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (live) stage.current.transport(transport); }, [transport, live]);

  return <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />;
}
