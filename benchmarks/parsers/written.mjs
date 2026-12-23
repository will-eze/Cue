// Typed / printed Bible references.   node --experimental-detect-module benchmarks/parsers/written.mjs
// Correct = exactly the passages in the text, in order, nothing else.
import fs from 'fs';
import { scanScriptureRefs } from '../../src/shared/scripture-ref.js';
import { BOOKS } from '../../src/main/db/bible-books.js';
import { verseCount, chapterCount } from '../../src/shared/verse-counts.js';
import { score, rng } from './score.mjs';
import { TALK } from './cases/talk.mjs';

// The abbreviations printed in study Bibles and sermon notes (SBL style first, then common).
const AB = 'Gen/Gn Exod/Ex Lev/Lv Num/Nm Deut/Dt Josh/Jos Judg/Jdg Ruth/Ru 1_Sam/1_Sm 2_Sam/2_Sm 1_Kgs/1_Ki 2_Kgs/2_Ki 1_Chr/1_Chron 2_Chr/2_Chron Ezra/Ezr Neh/Neh Esth/Est Job/Jb Ps/Psa Prov/Pr Eccl/Ecc Song/SOS Isa/Is Jer/Jr Lam/Lam Ezek/Eze Dan/Dn Hos/Hos Joel/Jl Amos/Am Obad/Ob Jonah/Jon Mic/Mi Nah/Na Hab/Hab Zeph/Zep Hag/Hg Zech/Zec Mal/Ml Matt/Mt Mark/Mk Luke/Lk John/Jn Acts/Ac Rom/Rm 1_Cor/1_Co 2_Cor/2_Co Gal/Ga Eph/Eph Phil/Php Col/Col 1_Thess/1_Th 2_Thess/2_Th 1_Tim/1_Tm 2_Tim/2_Tm Titus/Tit Phlm/Phm Heb/Heb Jas/Jam 1_Pet/1_Pt 2_Pet/2_Pt 1_John/1_Jn 2_John/2_Jn 3_John/3_Jn Jude/Jud Rev/Rv'.split(' ').map((x) => x.split('/').map((y) => y.replace('_', ' ')));
const one = new Set([31, 57, 63, 64, 65]);
const FORMS = {
  tune: [[(b, c, v) => `${b.name} ${c}:${v}`, 0], [(b, c, v) => `(${AB[b.num - 1][0]}. ${c}:${v})`, 0], [(b, c, v, e) => `${b.name} ${c}:${v}-${e}`, 1], [(b, c, v) => `as we read in ${AB[b.num - 1][0]} ${c}:${v}, the Lord`, 0]],
  held: [[(b, c, v) => `${b.name.toLowerCase()} ${c} v ${v}`, 0], [(b, c, v) => `${AB[b.num - 1][1]} ${c}:${v}`, 0], [(b, c, v, e) => `${AB[b.num - 1][0].toUpperCase()} ${c}:${v}–${e}`, 1], [(b, c, v) => `${b.name} ${c}.${v}`, 0], [(b, c, v) => `Text: ${b.name} chapter ${c} verse ${v}`, 0], [(b, c, v, e) => `${AB[b.num - 1][0]}. ${c} vv. ${v}-${e}`, 1]],
  // Written after the fixes that 'held' led to, so it is the unseen result.
  final: [[(b, c, v) => `${b.name} ch. ${c} v. ${v}`, 0], [(b, c, v, e) => `Reading: ${b.name} ${c}:${v}-${e} (NKJV)`, 1], [(b, c, v) => `${AB[b.num - 1][0]} ${c}: ${v}.`, 0], [(b, c, v) => `**${b.name.toUpperCase()} ${c}:${v}**`, 0], [(b, c, v, e) => `[cf. ${AB[b.num - 1][1]}. ${c}:${v} - ${e}]`, 1], [(b, c, v) => `Turn with me to ${b.name} chapter ${c}, verse ${v}`, 0]],
  // And again, after the comma fix 'final' led to.
  final2: [[(b, c, v) => `“…” – ${b.name} ${c}:${v}`, 0], [(b, c, v, e) => `${b.name} chapter ${c} verses ${v} to ${e}`, 1], [(b, c, v) => `${AB[b.num - 1][1]}. ${c}.${v};`, 0], [(b, c, v, e) => `2. Grace abounds (see ${b.name}, chapter ${c}:${v}-${e})`, 1], [(b, c, v) => `${b.name}\t${c}:${v}\t`, 0]],
  final3: [[(b, c, v) => `${b.name} ${c} verse ${v}`, 0], [(b, c, v, e) => `Lesson: ${AB[b.num - 1][0]} ${c}:${v} to ${e}`, 1], [(b, c, v) => `“${b.name} ${c}:${v}”, he said`, 0], [(b, c, v, e) => `${b.name} ${c}: ${v}–${e}, ESV`, 1], [(b, c, v) => `${b.name} Ch ${c} vs ${v}`, 0], [(b, c, v, e) => `${AB[b.num - 1][0]}.${c}:${v}-${e}`, 1]],
};
// "5,6" and "5-6" are the same verses; "Romans 8:28-30; 12:1-2" is one passage or two.
const same = (a) => a.join(' + ').replace(/(\d+),(\d+)/g, (m, x, y) => (+y === +x + 1 ? `${x}-${y}` : m)).replace(/; (?=\d)/g, ' + ').replace(/ \+ [1-3]?[ A-Za-z]+ (?=\d+:)/g, ' + ');
const judge = (c) => { const got = scanScriptureRefs(c.q).map((r) => r.ref); const ok = same(got) === same(c.w); return { result: ok ? 'ok' : got.length < c.w.length && got.every((g) => c.w.includes(g)) ? 'miss' : 'wrong', confident: !ok && got.some((g) => !c.w.includes(g)), input: c.q, want: c.w.join(' + ') || '(none)', got: got.join(' + ') || '(none)' }; };
for (const [split, seed] of [['tune', 31], ['held', 1999], ['final', 555], ['final2', 8080], ['final3', 616]]) {
  const r = rng(seed); const cases = [];
  for (const b of BOOKS) for (const [f, range] of FORMS[split]) {
    const c = 1 + Math.floor(r() * chapterCount(b.num)), n = verseCount(b.num, c), v = 1 + Math.floor(r() * (n - (range ? 1 : 0))), e = Math.min(n, v + 1 + Math.floor(r() * 5));
    cases.push({ q: f(b, c, v, e), w: [`${b.name} ${c}:${v}${range ? `-${e}` : ''}`] });
  }
  score('written reference: all 66 books', split, cases, judge);
}
// Hand-written (SYNTHETIC) lines as they stand in notes.
const HAND = {
  tune: [
    ['Rom. 8:28-30; 12:1-2', ['Romans 8:28-30', 'Romans 12:1-2']], ['See Ps. 23:1, 4', ['Psalms 23:1,4']], ['1st Corinthians 13:4-7', ['1 Corinthians 13:4-7']],
    ['Matt 5:3–12 & Luke 6:20–23', ['Matthew 5:3-12', 'Luke 6:20-23']], ['I Peter 2:9', ['1 Peter 2:9']], ['Read Psalm 91 tonight', ['Psalms 91']],
    ['John 3:16 (KJV)', ['John 3:16']], ['cf. Heb 4:12; Eph 6:17', ['Hebrews 4:12', 'Ephesians 6:17']], ['Genesis 1:26-2:3', ['Genesis 1:26-2:3']],
    ['The service starts at 10:30 and ends at 12:15', []], ['We had 3 people in Acts last week', []], ['Mark 2 seats at the front for the choir', []],
    ['Jude 24-25', ['Jude 1:24-25']], ['Isaiah 40:31.', ['Isaiah 40:31']], ['Is 5:30 too late for you?', []], ['James 1:5, 6', ['James 1:5-6']],
  ],
  held: [
    ['Gal. 5:22,23', ['Galatians 5:22-23']], ['Second Timothy 1:7', ['2 Timothy 1:7']], ['III John 2', ['3 John 1:2']], ['Phil 4:6-7, 13', ['Philippians 4:6-7,13']],
    ['Texts: Joshua 1:8; Psalm 1:1-3; Jer. 17:7,8', ['Joshua 1:8', 'Psalms 1:1-3', 'Jeremiah 17:7-8']], ['Exodus 14:13f', ['Exodus 14:13']], ['Song of Songs 2:4', ['Song of Solomon 2:4']],
    ['Rehearsal is on Friday at 6:30 with John', []], ['John 2 weeks ago told me', []], ['Job 1:21b', ['Job 1:21']], ['Mt. 28:18-20 // Mk. 16:15', ['Matthew 28:18-20', 'Mark 16:15']],
    ['Acts 2:42-47 NIV', ['Acts 2:42-47']], ['Philemon v. 6', ['Philemon 1:6']], ['1 Jn 4:7-8', ['1 John 4:7-8']], ['He won 3:1 on Saturday', []], ['Luke 15', ['Luke 15']],
  ],
  final: [
    ['Memory verse: Prov 3:5, 6', ['Proverbs 3:5-6']], ['1 Thess. 5:16, 17, 18', ['1 Thessalonians 5:16-17,18']], ['Num 6:24-26; Deut 28:1-2, 13', ['Numbers 6:24-26', 'Deuteronomy 28:1-2,13']],
    ['Jude v 3', ['Jude 1:3']], ['3rd John 1:2', ['3 John 1:2']], ['Hebrews 12: 1 - 2', ['Hebrews 12:1-2']], ['Revelation 21 and 22', ['Revelation 21']], ['Zech. 4:6 / Hag. 2:9', ['Zechariah 4:6', 'Haggai 2:9']],
    ['Bring 2 kings costumes for the play', []], ['Luke 5 minutes please', []], ['The score was 2:1', []], ['Ruth, 23, joined the choir', []], ['Ephesians chapter 6', ['Ephesians 6']],
    ['(Titus 2:11-14)', ['Titus 2:11-14']], ['Psalm 119:9, 11 and 105', ['Psalms 119:9,11']], ['Mal 3:10b', ['Malachi 3:10']], ['Judges 6:12, 14 men stood up', ['Judges 6:12']], ['Lk 4:18,19', ['Luke 4:18-19']],
  ],
};
for (const s of ['tune', 'held', 'final']) score('written reference: notes', s, HAND[s].map(([q, w]) => ({ q, w })), judge);
let n = 0, fires = 0; const lines = [...JSON.parse(fs.readFileSync(new URL('../../resources/bible/web.json', import.meta.url))).verses.map((v) => v.text.replace(/\/f[\s\S]*?\/f\*?/g, '')), ...JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items.flatMap((h) => h.lyrics.split('\n')), ...TALK];
for (const l of lines) { n++; const x = scanScriptureRefs(l); if (x.length) { fires++; if (fires <= 5 && !process.env.QUIET) console.log('  ', x[0].ref, '|', l.slice(0, 90)); } }
console.log(`false alarms over ${n} lines with no citation: ${fires}`);
