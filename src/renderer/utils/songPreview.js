// Inline song preview in the library (operator audit E2). Clicking a song used to open
// a modal that took the modal guard, so Space / GO / Esc did nothing until it closed.
// The preview is now a pane under the song list; these are its pure text rules
// (songPreview.test.mjs).
import { sectionLabels } from './sectionLabels.js';

const TYPE_LABELS = { verse: 'Verse', chorus: 'Chorus', bridge: 'Bridge', 'pre-chorus': 'Pre-Chorus', tag: 'Tag', intro: 'Intro', outro: 'Outro' };

// Sections to show: label ("Verse 1", "Chorus") + text with slide breaks (⁂) as blank
// lines. Empty sections are dropped; the index is kept so labels stay right.
export function previewSections(sections = []) {
  const list = sections || [];
  const labels = sectionLabels(list);
  const out = [];
  list.forEach((s, i) => {
    const text = String(s?.content || '').split('⁂').map((t) => t.trim()).filter(Boolean).join('\n\n');
    if (!text) return;
    out.push({ key: i, type: s.type, label: labels[i] || TYPE_LABELS[s.type] || s.type || 'Section', text });
  });
  return out;
}

// Clicking the song already in the pane closes it; any other song replaces it.
export function nextPreviewSong(current, clicked) {
  if (!clicked) return null;
  return current && current.id === clicked.id ? null : clicked;
}
