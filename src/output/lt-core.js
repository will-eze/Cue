// ── The lower third ───────────────────────────────────────────────────────────
// The one place the lyric band is drawn. The output window (lowerthird.js), the stream (stream-feed.js), the operator's
// monitors and the editors' previews (renderer/components/LowerThirdBand.jsx) all call CueLowerThird.mount(), so they
// can't disagree. A plain script: output windows load it with <script>, the operator imports it for its effect.
// Sizes are px on a 1920x1080 frame.
(function () {
  // The band's own style. The operator's copy is in renderer/utils/themeStyle.js: change both, a test compares them.
  const LT_OVERRIDE_KEYS = [
    'fontFamily', 'color', 'uppercase', 'align', 'bold', 'italic', 'underline', 'strikethrough',
    'letterSpacing', 'lineSpacing', 'textShadow', 'textStroke', 'fontSize',
    'listStyle', 'bulletSpacing', 'paragraphSpacing', 'ltBar', 'accent',
  ];
  // Never taken from the full screen: a list there has never shown on the band, and must not start to by itself.
  const LT_OWN_KEYS = ['listStyle', 'bulletSpacing', 'paragraphSpacing'];
  function resolveLtStyle(style) {
    if (!style) return style;
    const out = { ...style };
    for (const k of LT_OWN_KEYS) delete out[k];
    if (style.lt) for (const k of LT_OVERRIDE_KEYS) if (k in style.lt) out[k] = style.lt[k];
    return out;
  }
  // ── end of the shared block

  const CSS = `
    [data-lt="band"], [data-lt="band"] * { margin: 0; padding: 0; box-sizing: border-box; }
    [data-lt="band"] {
      position: absolute; bottom: 0; left: 0; right: 0; padding: 24px 60px 32px; min-height: 160px;
      background: transparent; display: flex; flex-direction: column; justify-content: flex-end;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    [data-lt="text"] {
      color: #fff; font-size: 48px; font-weight: 400; line-height: 1.2; text-align: center;
      text-shadow: 0 2px 8px rgba(0,0,0,0.6); white-space: pre-wrap;
    }
    [data-lt="copy"] { color: rgba(255,255,255,0.7); font-size: 18px; margin-top: 4px; }
    [data-lt="accent"] { height: 6px; width: 160px; border-radius: 3px; margin: 18px auto 0; display: none; }
    /* Split-verse (compare) view: both translations stacked in the band, a thin rule between them. */
    [data-lt="text"].split .split-verse + .split-verse { margin-top: 0.45em; padding-top: 0.45em; border-top: 2px solid rgba(255,255,255,0.22); }
    [data-lt="text"].split .split-verse-attr { font-size: 0.4em; opacity: 0.78; margin-top: 0.12em; font-weight: 600; letter-spacing: 0.03em; }
    /* Entrances (style.lt.anim), on the words so they never fight the slide transition on the band. */
    [data-lt="text"].ltin-fade { animation: ltin-fade 0.45s ease both; }
    [data-lt="text"].ltin-up   { animation: ltin-up   0.5s cubic-bezier(0.2,0.7,0.2,1) both; }
    [data-lt="text"].ltin-down { animation: ltin-down 0.5s cubic-bezier(0.2,0.7,0.2,1) both; }
    [data-lt="text"].ltin-left { animation: ltin-left 0.5s cubic-bezier(0.2,0.7,0.2,1) both; }
    @keyframes ltin-fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes ltin-up   { from { opacity: 0; transform: translateY(0.5em); } to { opacity: 1; transform: none; } }
    @keyframes ltin-down { from { opacity: 0; transform: translateY(-0.5em); } to { opacity: 1; transform: none; } }
    @keyframes ltin-left { from { opacity: 0; transform: translateX(-0.6em); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { [data-lt="text"] { animation: none !important; } }
  `;

  function esc(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderWithRuns(text, runs, scale = 1) {
    if (text == null || text === '') return '';
    text = String(text);
    // Drop malformed runs (null entries, non-numeric offsets) rather than throwing.
    const good = Array.isArray(runs)
      ? runs.filter((r) => r && typeof r === 'object' && Number.isFinite(Number(r.start)) && Number.isFinite(Number(r.end)))
          .map((r) => ({ ...r, start: Number(r.start), end: Number(r.end) }))
      : [];
    if (good.length === 0) return esc(text).replace(/\n/g, '<br>');
    const sorted = good.sort((a, b) => a.start - b.start);
    let html = '', pos = 0;
    for (const run of sorted) {
      const s = Math.min(Math.max(0, run.start), text.length);
      const e = Math.min(Math.max(s, run.end),   text.length);
      if (pos < s) html += esc(text.slice(pos, s)).replace(/\n/g, '<br>');
      const st = [];
      if (run.bold)       st.push('font-weight:700');
      if (run.italic)     st.push('font-style:italic');
      const deco = [run.underline && 'underline', run.strikethrough && 'line-through'].filter(Boolean).join(' ');
      if (deco)           st.push('text-decoration:' + deco);
      if (run.color)      st.push('color:' + run.color);
      if (run.fontFamily) st.push("font-family:" + String(run.fontFamily).replace(/"/g, "'"));
      // Inline run sizes scale with the global L3 font scale too, so a styled span
      // stays proportional to the surrounding lyric.
      if (run.fontSize)   st.push('font-size:' + (Number(run.fontSize) * scale) + 'px');
      const inner = esc(text.slice(s, e)).replace(/\n/g, '<br>');
      html += st.length ? '<span style="' + st.join(';') + '">' + inner + '</span>' : inner;
      pos = e;
    }
    if (pos < text.length) html += esc(text.slice(pos)).replace(/\n/g, '<br>');
    return html;
  }

  // Lists and the gap between paragraphs. The same rules as fullscreen.js renderTextContent.
  function renderText(text, runs, style, scale) {
    text = String(text ?? '');
    const { listStyle, bulletSpacing, paragraphSpacing } = style || {};
    const list = listStyle && listStyle !== 'none';
    if (!list && !paragraphSpacing) return renderWithRuns(text, runs, scale);
    const gap = list ? '\n' : '\n\n', parts = [];
    let at = 0;
    for (const part of text.split(gap)) {
      const start = at, end = at + part.length;
      at = end + gap.length;
      if (list && !part.trim()) continue;
      const own = (Array.isArray(runs) ? runs : []).filter((r) => r && r.end > start && r.start < end)
        .map((r) => ({ ...r, start: Math.max(0, r.start - start), end: Math.min(part.length, r.end - start) }));
      parts.push(renderWithRuns(part, own, scale));
    }
    if (list) {
      const tag = listStyle === 'decimal' ? 'ol' : 'ul';
      return `<${tag} style="padding-left:1.5em;list-style-type:${listStyle === 'decimal' ? 'decimal' : 'disc'}">`
        + parts.map((p) => `<li style="${bulletSpacing ? `margin-bottom:${Number(bulletSpacing)}em` : ''}">${p}</li>`).join('') + `</${tag}>`;
    }
    return parts.map((p, i) => `<div style="${i < parts.length - 1 ? `margin-bottom:${Number(paragraphSpacing)}em` : ''}">${p}</div>`).join('');
  }
  // How tall those gaps are together, in em, so a line limit counts lines and not gaps.
  function gapsOf(text, s) {
    if (s?.listStyle && s.listStyle !== 'none') return (Number(s.bulletSpacing) || 0) * text.split('\n').filter((l) => l.trim()).length;
    return s?.paragraphSpacing ? Number(s.paragraphSpacing) * (text.split('\n\n').length - 1) : 0;
  }

  function buildShadow(shadow) {
    if (!shadow) return '';
    if (!shadow.enabled) return 'none';
    return `${shadow.x ?? 0}px ${shadow.y ?? 2}px ${shadow.blur ?? 16}px ${shadow.color ?? '#000'}`;
  }

  function buildBarBg(ltBar) {
    if (!ltBar) return 'transparent';
    // A theme may author an explicit CSS background (gradient/solid) for the bar;
    // it wins over the computed rgba fade. License-free, matches fullscreen bgCss.
    if (ltBar.css) return ltBar.css;
    const c  = ltBar.color   ?? '#000000';
    const op = ltBar.opacity ?? 0.8;
    const r  = parseInt(c.slice(1, 3), 16) || 0;
    const g  = parseInt(c.slice(3, 5), 16) || 0;
    const b  = parseInt(c.slice(5, 7), 16) || 0;
    if (ltBar.solid) return `rgba(${r},${g},${b},${op})`;
    return `linear-gradient(to top, rgba(${r},${g},${b},${op}) 0%, rgba(${r},${g},${b},${(op * 0.7).toFixed(2)}) 70%, transparent 100%)`;
  }

  // The lines + title a presentation payload puts in the band. Current payloads carry `ltLines`
  // (one string per line, the current page) and `ltTitle`; an older payload only has `ltText`
  // (title as its first line), which is split here so both render the same way.
  function presLinesOf(payload) {
    if (payload.ltMode === 'hide') return { title: '', lines: [] };
    const title = (typeof payload.ltTitle === 'string' ? payload.ltTitle : '').trim();
    if (Array.isArray(payload.ltLines)) {
      return { title, lines: payload.ltLines.map((l) => String(l ?? '').trim()).filter(Boolean) };
    }
    let lines = (typeof payload.ltText === 'string' ? payload.ltText : '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (title && lines[0] === title) lines = lines.slice(1);
    return { title, lines };
  }

  // `el`: the band, holding the words and the small print ([data-lt]), or an empty element to fill.
  // `height`: how tall the frame is, for the limits below.
  function mount(el, { height = () => 1080 } = {}) {
    const root = el.getRootNode();
    const head = root.head || root;
    if (!head.querySelector('style[data-lt-css]')) {
      const css = document.createElement('style');
      css.dataset.ltCss = ''; css.textContent = CSS;
      head.prepend(css); // first, so the page's own rules win
    }
    el.dataset.lt = 'band';
    if (!el.querySelector('[data-lt="text"]')) el.innerHTML = '<div data-lt="text"></div><div data-lt="copy"></div>';
    const textEl = el.querySelector('[data-lt="text"]'), copyright = el.querySelector('[data-lt="copy"]');
    const accentEl = document.createElement('div');
    accentEl.dataset.lt = 'accent';
    textEl.insertAdjacentElement('afterend', accentEl);
    let visible = false; // is the band up? The entrance plays only when it first appears
    let refit = null;

    function applyStyle(s, scale) {
      const el = textEl;
      // Treat a missing style_json as the app default rather than bailing out: a song
      // whose style is all-default saves style_json = null, and the default alignment
      // is CENTRE. The old early-return left #text on the CSS default (left), so
      // centred lyrics rendered left-aligned in the output (fullscreen.css defaults
      // #text to centre, which is why only the lower-third was affected).
      s = s || {};
      // Full width so text-align has the whole band to work within (matches the editor
      // preview, which renders the text in a full-width bar) — without it a flex edge
      // case could shrink the element and make centre/right alignment look like no-op.
      el.style.width           = '100%';
      // Clear any split-verse auto-fit constraints left from a previous slide.
      el.style.maxHeight       = '';
      el.style.overflow        = '';
      el.style.fontFamily      = s.fontFamily   || '';
      el.style.textAlign       = s.align        || 'center';
      el.style.fontWeight      = s.bold         ? '700' : '400';
      el.style.fontStyle       = s.italic       ? 'italic' : 'normal';
      el.style.textDecoration  = [s.underline && 'underline', s.strikethrough && 'line-through'].filter(Boolean).join(' ') || 'none';
      // L3 font size = the authored size × the global L3 scale. The base mirrors the
      // FULLSCREEN default (72px in fullscreen.css) when the style sets none, so at
      // 100% the lower-third matches the screen and the operator can dial it smaller.
      el.style.fontSize        = (Number(s.fontSize) || 72) * scale + 'px';
      el.style.color           = s.color        || '';
      el.style.lineHeight      = s.lineSpacing  ? String(s.lineSpacing) : '';
      el.style.letterSpacing   = s.letterSpacing ? s.letterSpacing + 'em' : '';
      el.style.textTransform   = s.uppercase    ? 'uppercase' : 'none';
      // Mirror the editor exactly: an explicitly-disabled shadow → none; an enabled one
      // → its values; no shadow config → fall back to the stylesheet default.
      const sh = buildShadow(s.textShadow);
      el.style.textShadow = sh || '';
      el.style.webkitTextStroke = (s.textStroke && s.textStroke.enabled)
        ? `${s.textStroke.width ?? 2}px ${s.textStroke.color ?? '#000'}`
        : '';
    }

    function applyAccent(accent, align) {
      accentEl.style.margin = align === 'left' ? '18px auto 0 0' : align === 'right' ? '18px 0 0 auto' : '18px auto 0'; // the side the words are on
      if (accent && accent.enabled) {
        accentEl.style.background = accent.color || '#e7c98a';
        accentEl.style.display = 'block';
      } else {
        accentEl.style.display = 'none';
      }
    }

    // Shape and place (style.lt.form, style.lt.anchor). The bar's fill is on the band, or on the words when they sit in a
    // box or pill of their own size. "none" is just the words.
    function applyLtForm(form, anchor, barBg) {
      form = form || 'band';
      anchor = anchor || 'bottom';
      if (anchor === 'top') { el.style.top = '0'; el.style.bottom = 'auto'; el.style.justifyContent = 'flex-start'; }
      else if (anchor === 'center') { el.style.top = '0'; el.style.bottom = '0'; el.style.justifyContent = 'center'; }
      else { el.style.top = 'auto'; el.style.bottom = '0'; el.style.justifyContent = 'flex-end'; }

      const align = textEl.style.textAlign || 'center';
      if (form === 'box' || form === 'pill') {
        el.style.background = 'transparent';
        el.style.alignItems = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
        textEl.style.width = 'auto';
        textEl.style.display = 'inline-block';
        textEl.style.background = barBg;
        textEl.style.padding = form === 'pill' ? '0.35em 1.1em' : '0.4em 0.85em';
        textEl.style.borderRadius = form === 'pill' ? '999px' : '16px';
      } else {
        el.style.alignItems = '';
        textEl.style.width = '100%';
        textEl.style.display = '';
        textEl.style.padding = '';
        textEl.style.borderRadius = '';
        el.style.background = form === 'none' ? 'transparent' : barBg;
        textEl.style.background = '';
      }
    }

    const LT_ANIM_CLASS = { fade: 'ltin-fade', 'slide-up': 'ltin-up', 'slide-left': 'ltin-left', 'slide-down': 'ltin-down' };
    function applyLtAnim(anim) {
      const cls = LT_ANIM_CLASS[anim];
      textEl.classList.remove('ltin-fade', 'ltin-up', 'ltin-left', 'ltin-down');
      if (!cls) return;
      void textEl.offsetWidth; // force reflow so the animation restarts
      textEl.classList.add(cls);
    }

    function fitSplitText(maxPx, maxH) {
      const cap = Math.max(20, maxPx);
      textEl.style.maxHeight = maxH + 'px';
      textEl.style.overflow = 'hidden';
      textEl.style.fontSize = cap + 'px';
      if (textEl.scrollHeight > maxH) {
        let lo = 20, hi = cap;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          textEl.style.fontSize = mid + 'px';
          if (textEl.scrollHeight <= maxH) lo = mid; else hi = mid;
        }
        textEl.style.fontSize = lo + 'px';
      }
      if (textEl.scrollHeight <= maxH) textEl.style.overflow = ''; // it all fits: don't cut deep letters, outlines or shadows
    }

    // Presentation pages are explicit lines (each its own nowrap block), so fit both ways: shrink the
    // font until the block is within maxH tall AND no line is wider than the band.
    function fitPresLines(maxPx, maxH) {
      const cap = Math.max(20, maxPx);
      textEl.style.maxHeight = maxH + 'px';
      textEl.style.overflow = 'hidden';
      const fits = () => textEl.scrollHeight <= maxH && textEl.scrollWidth <= textEl.clientWidth + 1;
      textEl.style.fontSize = cap + 'px';
      if (fits()) { textEl.style.overflow = ''; return; }
      let lo = 20, hi = cap;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        textEl.style.fontSize = mid + 'px';
        if (fits()) lo = mid; else hi = mid;
      }
      textEl.style.fontSize = lo + 'px';
      if (fits()) textEl.style.overflow = '';
    }

    function applyCopyrightStyle(cs, defaultAlign) {
      const el = copyright;
      el.style.textAlign       = (cs && cs.align) || defaultAlign || '';
      el.style.fontFamily      = cs?.fontFamily || '';
      el.style.fontSize        = cs?.fontSize ? cs.fontSize + 'px' : '';
      el.style.color           = cs?.color || '';
      el.style.fontWeight      = cs?.bold ? '700' : '';
      el.style.fontStyle       = cs?.italic ? 'italic' : '';
      el.style.textDecoration  = [cs?.underline && 'underline', cs?.strikethrough && 'line-through'].filter(Boolean).join(' ') || '';
      el.style.textTransform   = cs?.uppercase ? 'uppercase' : '';
      el.style.letterSpacing   = cs?.letterSpacing ? cs.letterSpacing + 'em' : '';
      el.style.textShadow      = cs?.textShadow?.enabled
        ? `${cs.textShadow.x ?? 0}px ${cs.textShadow.y ?? 2}px ${cs.textShadow.blur ?? 16}px ${cs.textShadow.color ?? '#000'}` : '';
      el.style.webkitTextStroke = cs?.textStroke?.enabled
        ? `${cs.textStroke.width ?? 2}px ${cs.textStroke.color ?? '#000'}` : '';
    }

    function clear() {
      el.style.background = 'transparent';
      textEl.className = '';
      textEl.innerHTML = '';
      textEl.style.fontSize = textEl.style.maxHeight = textEl.style.overflow = '';
      textEl.style.background = textEl.style.padding = '';
      copyright.textContent = '';
      accentEl.style.display = 'none';
      visible = false; refit = null;
    }

    // Draws one slide, as main sends it. `animate`: play the entrance if the band was down.
    function show(payload, { animate = false } = {}) {
      if (!payload || typeof payload !== 'object') { clear(); return; }
      // Clear, logo, a clip or live input: no band.
      if (payload.type === 'clear' || payload.type === 'logo' || payload.media || payload.liveInput) { clear(); return; }
      // Presentation slide: the full canvas (`elements`) never fits a band, so the operator
      // sends the slide's derived text (`ltText`, optional `ltTitle` first line, see
      // shared/presentation-lt-text.js). No text / hidden / image-only slide → blank band.
      const isPres = !!payload.elements;
      const pres = isPres ? presLinesOf(payload) : null;
      if (isPres && !pres.lines.length && !pres.title) { clear(); return; }
      const text = isPres || typeof payload.text !== 'string' ? '' : payload.text;
      // A non-object style is treated as null (= all-default, centre aligned), never a bail-out.
      const style = payload.styleJson && typeof payload.styleJson === 'object' ? payload.styleJson : null;
      const s = resolveLtStyle(style), lt = style?.lt || {};
      // Global lower-third font scale (Settings, a fraction). Main attaches it to every content payload.
      const scale = Number(payload.ltFontScale) > 0 ? Number(payload.ltFontScale) : 1;
      const entrance = animate && !visible ? lt.anim : null;
      visible = true;

      textEl.className = '';
      applyStyle(s, scale);
      applyLtForm(lt.form, lt.anchor, buildBarBg(s?.ltBar));
      applyAccent(s?.accent, s?.align);

      const px = (Number(s?.fontSize) || 72) * scale, tall = height();
      // Split-verse (compare) view: stack both translations in the band, each with its own attribution, at the largest
      // size that keeps them within ~60% of the screen.
      const sv = payload.scriptureVerses;
      if (Array.isArray(sv) && sv.length > 1) {
        textEl.classList.add('split');
        textEl.innerHTML = sv.filter((b) => b && typeof b === 'object').map((b) =>
          `<div class="split-verse"><div class="split-verse-body">${renderWithRuns(b.text || '', s?.runs, scale)}</div>`
          + `<div class="split-verse-attr">${esc(b.attribution || '')}</div></div>`).join('');
        copyright.textContent = '';
        refit = () => fitSplitText(px, Math.round(tall * 0.6));
      } else if (isPres) {
        // Plain text through the same band as lyrics: one nowrap block per page line, the title
        // (repeated on every page) as a bolder first line.
        textEl.innerHTML = (pres.title ? '<div style="font-weight:700;white-space:nowrap">' + esc(pres.title) + '</div>' : '')
          + pres.lines.map((l) => '<div style="white-space:nowrap">' + esc(l) + '</div>').join('');
        refit = () => fitPresLines(px, Math.round(tall * 0.45));
      } else {
        textEl.innerHTML = renderText(text, s?.runs, s, scale);
        // Line budget: the theme's or song's own (lt.maxLines), else the slide's Max Lines (payload.slideMaxLines).
        // Either way the band stays within ~45% of the frame, so a long slide never runs off the screen.
        const max = Number(lt.maxLines) || Number(payload.slideMaxLines) || 0;
        const capH = max > 0 ? Math.ceil((max * (Number(s?.lineSpacing) || 1.2) + gapsOf(text, s)) * px) : Infinity;
        refit = () => fitSplitText(px, Math.min(capH, Math.round(tall * 0.45)));
      }
      refit();
      applyLtAnim(entrance);
      if (textEl.classList.contains('split')) return;
      copyright.textContent = typeof payload.copyright === 'string' ? payload.copyright : '';
      // Scripture attribution ("John 1:1 (KJV)") right-aligned + stylable; song copyright inherits.
      const cs = resolveLtStyle(payload.copyrightStyle && typeof payload.copyrightStyle === 'object' ? payload.copyrightStyle : null);
      applyCopyrightStyle(cs, payload.copyrightAlign === 'right' ? 'right' : '');
      if (!cs?.color) copyright.style.color = CueTextFit.smallPrint(s?.color).color; // dark on a light bar
    }

    const again = () => refit?.(); // measured in a stand-in font until now
    document.fonts.addEventListener('loadingdone', again);
    return { el, textEl, copyright, show, clear, destroy: () => document.fonts.removeEventListener('loadingdone', again) };
  }

  window.CueLowerThird = { mount };
})();
