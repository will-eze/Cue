// Where a theme puts the words. Any theme can use any of these; the middle is the usual one.
// `shade`: a theme shaded on one side has that shade moved here, so it stays behind the words.
export const TEXT_LAYOUTS = [
  { id: 'centre', name: 'Centre', align: 'center', verticalAlign: 'center', textBox: null },
  { id: 'top', name: 'Top', align: 'center', verticalAlign: 'top', textBox: { x: 6, y: 7, w: 88, h: 54 }, shade: 'top' },
  { id: 'bottom', name: 'Bottom', align: 'center', verticalAlign: 'bottom', textBox: { x: 6, y: 40, w: 88, h: 52 }, shade: 'bottom' },
  { id: 'left', name: 'Left', align: 'left', verticalAlign: 'center', textBox: { x: 6, y: 8, w: 64, h: 84 }, shade: 'left' },
  { id: 'top-left', name: 'Top left', align: 'left', verticalAlign: 'top', textBox: { x: 6, y: 8, w: 76, h: 60 }, shade: 'top' },
  { id: 'bottom-left', name: 'Bottom left', align: 'left', verticalAlign: 'bottom', textBox: { x: 6, y: 34, w: 76, h: 58 }, shade: 'bottom' },
];

export function layoutOf(style) {
  return TEXT_LAYOUTS.find((l) => l.align === (style?.align || 'center') && l.verticalAlign === (style?.verticalAlign || 'center'))?.id || null;
}

export function withLayout(style, id) {
  const l = TEXT_LAYOUTS.find((x) => x.id === id);
  if (!l) return style;
  const next = { ...style, align: l.align, verticalAlign: l.verticalAlign, textBox: l.textBox };
  if (l.shade && ['left', 'right', 'top', 'bottom'].includes(style?.treatment?.scrim)) next.treatment = { ...style.treatment, scrim: l.shade };
  return next;
}
