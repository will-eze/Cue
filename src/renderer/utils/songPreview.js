// Pure text rules for the song preview pop-up (songPreview.test.mjs). The pop-up takes no
// modal guard, so GO and the other live keys keep working while it is open.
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
