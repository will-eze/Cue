// ── Text fitting ──────────────────────────────────────────────────────────────
// The one place full-screen words are sized. Output windows load it with <script>; the operator's monitors
// and previews import it for its effect (renderer/components/FittedText.jsx). Both get window.CueTextFit.
(function () {
  const AUTO_MAX = 200; // px on a 1080 screen, so a one-word slide doesn't fill the wall
  const LYRIC = 60;     // a line this short is a lyric line: it breaks once at most
  const SAFE = 0.05;    // share of the screen Auto fit keeps clear on every side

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

  // Height of a capital letter as a share of the font size. Fonts differ a lot, so the same px don't look the same.
  const caps = new Map();
  let pen;
  function capHeight(family, weight) {
    const key = `${weight} 200px ${family}`;
    if (caps.has(key)) return caps.get(key);
    pen ??= document.createElement('canvas').getContext('2d');
    pen.font = key;
    const cap = pen.measureText('H').actualBoundingBoxAscent / 200 || 0.7;
    if (document.fonts.check(key)) caps.set(key, cap); // not while a stand-in font is showing
    return cap;
  }

  // Put back what an earlier autoFit() changed, for the other ways of sizing.
  function reset(el) {
    for (const br of el.querySelectorAll('br[data-fit]')) br.replaceWith(' ');
    el.normalize();
    el.style.textWrap = el.style.padding = '';
    for (const line of el.children) line.style.whiteSpace = '';
  }

  // Each authored line in its own block, so it can be measured and balanced. Leaves lists and the like alone.
  function lines(el) {
    if (el.querySelector(':scope > div, :scope > p, :scope > ul, :scope > ol') || el.querySelector(':scope > * br')) return [...el.children];
    const out = [document.createElement('div')];
    for (const n of [...el.childNodes]) {
      if (n.nodeName === 'BR') out.push(document.createElement('div'));
      else if (n.nodeType === 3 && n.data.includes('\n')) n.data.split('\n').forEach((t, i) => { if (i) out.push(document.createElement('div')); if (t) out.at(-1).append(t); });
      else out.at(-1).append(n);
    }
    for (const d of out) if (!d.textContent.trim()) d.replaceChildren(document.createElement('br'));
    el.replaceChildren(...out);
    return out;
  }

  // Break a line at the space nearest its middle: decided by the words, so every font breaks in the same place.
  function halve(line) {
    const text = line.textContent, mid = text.length / 2;
    let at = -1;
    for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) if (i > 0 && i < text.length - 1 && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
    if (at < 0) return;
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(), seen = 0; n; seen += n.data.length, n = walk.nextNode()) {
      if (at >= seen + n.data.length) continue;
      const rest = n.splitText(at - seen);
      rest.data = rest.data.slice(1);
      const br = document.createElement('br');
      br.dataset.fit = '';
      rest.before(br);
      return;
    }
  }

  // Auto fit: all the words, as large as they go in their own font, with padding all round.
  //  - Never taller than the same words would be in the reference font, so a narrow font doesn't balloon.
  //    `scale` moves that ceiling, for a theme that is meant to be big (or small).
  //  - A line breaks only when that makes the words at least 30% bigger. The reference font decides it, so
  //    changing the theme doesn't move the breaks. A word never breaks.
  function autoFit(el, minPx, maxPx, room, scale = 1) {
    reset(el);
    const css = el.style, box = el.parentElement, screen = box.offsetParent || document.documentElement;
    const pad = getComputedStyle(box), px = (v) => parseFloat(v) || 0;
    const W = screen.clientWidth, H = screen.clientHeight;
    const gap = (share, has) => Math.max(0, Math.round(share - has)) + 'px';
    css.boxSizing = 'border-box';
    css.padding = [
      gap(H * SAFE, box.offsetTop + px(pad.paddingTop)),
      gap(W * SAFE, W - box.offsetLeft - box.offsetWidth + px(pad.paddingRight)),
      gap(H * SAFE, H - box.offsetTop - box.offsetHeight + px(pad.paddingBottom)),
      gap(W * SAFE, box.offsetLeft + px(pad.paddingLeft)),
    ].join(' ');

    const all = lines(el);
    const lyric = all.length > 1 ? all.filter((l) => l.textContent.length <= LYRIC) : [];
    const prose = lyric.length < all.length;
    const fits = () => el.offsetHeight <= room + 1 && all.every((l) => l.scrollWidth <= l.clientWidth + 1);
    const KEYS = ['fontFamily', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform', 'lineHeight', 'whiteSpace', 'wordBreak'];
    const own = Object.fromEntries(KEYS.map((k) => [k, css[k]]));
    css.textWrap = 'balance';
    css.wordBreak = 'normal';

    // 1. The reference font: how tall may the letters be, and which lines break?
    Object.assign(css, { fontFamily: 'Inter', fontWeight: '400', fontStyle: 'normal', letterSpacing: '0', textTransform: 'none', lineHeight: '1.25', whiteSpace: 'pre-wrap' });
    const rows = (l) => l.offsetHeight / parseFloat(getComputedStyle(el).lineHeight);
    const wrapped = fitFont(el, minPx, maxPx, () => fits() && lyric.every((l) => rows(l) < 2.5));
    const broken = lyric.filter((l) => rows(l) > 1.5);
    css.whiteSpace = 'pre';
    const whole = fitFont(el, minPx, maxPx, fits);
    const keep = fits() && whole * 1.3 >= wrapped;
    const height = (keep ? whole : wrapped) * capHeight('Inter', 400);

    // 2. The theme's own font, up to that height.
    Object.assign(css, own, { wordBreak: 'normal' });
    // On the lines, and left there: with wrapping back on, a line that fits to the pixel can still wrap.
    const hold = (v) => all.forEach((l) => { l.style.whiteSpace = v; });
    hold(keep || !prose ? 'pre' : '');
    if (!keep) broken.forEach(halve);
    const cs = getComputedStyle(el);
    const ceiling = Math.max(minPx, Math.round(height / capHeight(cs.fontFamily, cs.fontWeight) * scale));
    fitFont(el, minPx, ceiling, fits);
    if (!fits()) { hold(''); fitFont(el, minPx, ceiling, fits); } // even the smallest is too wide
    css.wordBreak = own.wordBreak;
  }

  // Colour of the copyright or reference line when the theme doesn't set one: light, or dark on a theme with dark words.
  function smallPrint(words) {
    const [r, g, b] = /^#[0-9a-f]{6}/i.test(words || '') ? [1, 3, 5].map((i) => parseInt(words.slice(i, i + 2), 16)) : [255, 255, 255];
    return r * 0.3 + g * 0.59 + b * 0.11 < 110 ? { color: 'rgba(0,0,0,0.65)', textShadow: 'none' } : { color: 'rgba(255,255,255,0.7)', textShadow: '0 1px 6px rgba(0,0,0,0.8)' };
  }

  window.CueTextFit = { smallPrint, AUTO_MAX, fitFont, textRoom, autoFit, reset };
})();
