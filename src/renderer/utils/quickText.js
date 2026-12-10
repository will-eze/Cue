// Quick text slide (operator audit W4): a one-off notice (Wi-Fi details, "please
// silence your phones") as a `slide` rundown item, without building a presentation.
// The slide is styled by the slide theme (per-kind default → app default), like any
// slide. Pure so it's unit-testable (quickText.test.mjs).

export const QUICK_TEXT_MAX = 2000;

// Tidy what the operator typed: trailing spaces off every line, at most one blank line
// in a row, no blank lines at the ends, capped length. '' = nothing worth adding.
export function normaliseQuickText(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  const out = [];
  for (const l of lines) {
    if (l === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n').slice(0, QUICK_TEXT_MAX);
}

// Palette row label for typed text: the first line, shortened.
export function quickTextLabel(text, max = 40) {
  const first = normaliseQuickText(text).split('\n')[0] || '';
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}
