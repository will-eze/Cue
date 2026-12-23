// Sermon notes → slide plan.   node --experimental-detect-module benchmarks/parsers/sermon.mjs
// Scored per item: the title, each point heading (in order), each body sentence kept whole in
// one bullet, and each Bible passage. wrong = a heading or passage that isn't in the notes.
import { buildSermonStructure, docxXmlToText } from '../../src/main/import/sermon-import.js';
import { score } from './score.mjs';
import { SERMONS, STYLES, OUTLINE } from './cases/sermons.mjs';

const plain = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/\(cont\.\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const noNum = (t) => plain(t).replace(/^(?:point )?(?:\d+|i{1,3}|iv|v) /, '');
export function judgeDoc(s, d, name) {
  const out = []; const { title, slides } = buildSermonStructure(d.docx ? docxXmlToText(d.docx) : d.text);
  const add = (result, what, want, got, confident) => out.push({ result, confident, input: `[${name}] ${s.title}: ${what}`, want, got });
  add(plain(title) === plain(s.title) ? 'ok' : 'wrong', 'title', s.title, title);
  const heads = []; for (const x of slides.slice(1)) if (x.title && x.role !== 'scripture') { const h = noNum(x.title); if (h !== heads[heads.length - 1]) heads.push(h); }
  const wantH = s.points.map(([h]) => plain(h)); let at = 0;
  for (const h of wantH) { const k = heads.indexOf(h, at); if (k >= 0) { at = k + 1; add('ok'); } else add('miss', 'heading', h, heads.join(' | ')); }
  for (const h of heads) if (!wantH.includes(h) && !/ part \d$/.test(h) && h !== 'introduction') add('wrong', 'extra heading', '(none)', h, true);
  const bullets = slides.flatMap((x) => x.bullets || []).map(plain).join(' ¦ ');
  for (const [, b] of s.points) for (const line of b) for (const sent of line.split(/(?<=[.?!])\s+(?=[A-Z])/)) {
    const p = plain(sent); if (p.length < 25 || /^\W*[“"]/.test(sent)) continue;
    add(bullets.includes(p) ? 'ok' : 'miss', 'sentence whole', p, bullets.slice(0, 200));
  }
  const refs = new Set(slides.flatMap((x) => [x.reference, x.subtitle, x.caption, ...(x.bullets || [])]).filter(Boolean).flatMap((t) => s.refs.filter((r) => t.includes(r) || slides.some((y) => y.reference === r))));
  for (const r of s.refs) add(refs.has(r) || (d.outline && slides.length) ? 'ok' : 'miss', 'passage', r, slides.filter((x) => x.reference).map((x) => x.reference).join(', '));
  for (const x of slides) if (x.reference && !s.refs.includes(x.reference)) add('wrong', 'extra passage', '(none)', x.reference, true);
  return out;
}
for (const split of ['tune', 'held']) for (const [name, f] of Object.entries(STYLES[split])) score(`sermon: ${name}`, split, SERMONS[split].flatMap((s) => judgeDoc(s, f(s), name)), (x) => x);
for (const split of ['tune', 'held']) score('sermon: three-tier outline', split, SERMONS[split].flatMap((s) => judgeDoc(s, { ...OUTLINE(s), outline: true }, 'outline')), (x) => x);
