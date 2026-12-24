// Stands in for main: keeps the callbacks the output page registers, so the check can send it slides.
const cbs = {}; window.__cbs = cbs;
window.cueOutput = new Proxy({}, { get: (_t, n) => (...a) => { if (typeof a[0] === 'function') { cbs[n] = a[0]; return () => {}; } return Promise.resolve(null); }, has: () => true });
