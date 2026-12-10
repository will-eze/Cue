// Take every broadcast graphic (lower third, ticker, countdown, custom) off air on every
// destination. ONE path shared by the Graphics tab's "Clear all" and the transport bar's
// Graphics chip, so the two can never disagree about what "all" means. Program Clear
// (Esc) deliberately doesn't touch the overlay bus — this is the graphics equivalent.
export function clearAllGraphics() {
  const o = window.cue.output;
  o.graphic.hide();
  o.ticker.hide();
  o.countdown.hide();
  o.graphic.hideCustom();
}
