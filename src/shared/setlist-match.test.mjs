// Unit tests for set-list segmentation + matching against an in-memory library.
//   node --experimental-detect-module src/shared/setlist-match.test.mjs
import { matchSetList, readSetList, firstLyricLine, cleanTitleLine, isSegmentHeader, segmentSetList, words } from './setlist-match.js';

let pass = 0, fail = 0;
const ok = (label, cond, extra) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`, extra !== undefined ? JSON.stringify(extra, null, 0).slice(0, 600) : ''); } };

// ── Fake library: public-domain hymns + invented songs ──────────────────────
const SONGS = [
  ['Amazing Grace', 'John Newton', ['Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found\nWas blind but now I see', 'Twas grace that taught my heart to fear\nAnd grace my fears relieved']],
  ['Great Is Thy Faithfulness', 'Thomas Chisholm', ['Great is Thy faithfulness O God my Father\nThere is no shadow of turning with Thee', 'Summer and winter and springtime and harvest\nSun moon and stars in their courses above', 'Great is Thy faithfulness great is Thy faithfulness\nMorning by morning new mercies I see']],
  ['GHS 12 - Blessed Assurance', null, ['Blessed assurance Jesus is mine\nOh what a foretaste of glory divine', 'This is my story this is my song\nPraising my Saviour all the day long']],
  ['GHS 47 - It Is Well', null, ['When peace like a river attendeth my way\nWhen sorrows like sea billows roll', 'It is well with my soul\nIt is well it is well with my soul']],
  ['Holy, Holy, Holy', 'Reginald Heber', ['Holy holy holy Lord God Almighty\nEarly in the morning our song shall rise to Thee']],
  ['Be Thou My Vision', null, ['Be Thou my vision O Lord of my heart\nNaught be all else to me save that Thou art']],
  ['Rock of Ages', 'Augustus Toplady', ['Rock of ages cleft for me\nLet me hide myself in Thee']],
  ['What a Friend We Have in Jesus', 'Joseph Scriven', ['What a friend we have in Jesus\nAll our sins and griefs to bear']],
  ['To God Be the Glory', 'Fanny Crosby', ['To God be the glory great things He hath done\nSo loved He the world that He gave us His Son', 'Praise the Lord praise the Lord\nLet the earth hear His voice']],
  ['Crown Him with Many Crowns', null, ['Crown Him with many crowns\nThe Lamb upon His throne']],
  ['Abide with Me', 'Henry Lyte', ['Abide with me fast falls the eventide\nThe darkness deepens Lord with me abide']],
  ['Jesus Paid It All', null, ['I hear the Saviour say\nThy strength indeed is small', 'Jesus paid it all\nAll to Him I owe\nSin had left a crimson stain\nHe washed it white as snow']],
  ['I Surrender All', null, ['All to Jesus I surrender\nAll to Him I freely give', 'I surrender all I surrender all\nAll to Thee my blessed Saviour']],
  ['Standing on the Promises', null, ['Standing on the promises of Christ my King\nThrough eternal ages let His praises ring']],
  ['There Is Power in the Blood', null, ['Would you be free from the burden of sin\nThere is power in the blood', 'There is power power wonder working power\nIn the blood of the Lamb']],
  ['When I Survey the Wondrous Cross', 'Isaac Watts', ['When I survey the wondrous cross\nOn which the Prince of glory died']],
  ['Come Thou Fount', 'Robert Robinson', ['Come Thou fount of every blessing\nTune my heart to sing Thy grace']],
  ['Imela (Thank You)', 'Invented', ['Imela imela Onye nwe anyi\nWe lift our hands in thanks today', 'You carried us through the night\nImela imela']],
  ['River of Mercy', 'Invented', ['There is a river flowing from Your throne\nCarry me deeper into Your love', 'River of mercy wash over me\nRiver of mercy set my spirit free']],
  ['Faithful One Forever', 'Invented', ['Morning comes and You are with me\nEvening falls and You remain', 'Faithful one forever You will never fail\nFaithful one forever You prevail']],
  ['Lamp Unto My Feet', 'Invented', ['Your word is a lamp unto my feet\nA light unto my path today']],
  ['Open the Floodgates', 'Invented', ['Open the floodgates of heaven\nLet the rain come down on us']],
  ['Ancient Gates', 'Invented', ['Lift up your heads O ancient gates\nThe King of glory enters in']],
  ['Holy Fire', 'Invented', ['Send Your holy fire burn within us\nSet our hearts ablaze']],
];
const lib = (() => {
  const songs = SONGS.map(([title, author, secs], i) => ({ id: i + 1, title, author, sections: secs }));
  const textOf = (id) => songs.find((s) => s.id === id).sections.join('\n');
  return {
    songs: songs.map((s) => ({ id: s.id, title: s.title, author: s.author, firstLines: s.sections.map((c) => c.split('\n')[0]) })),
    textOf,
    // Emulates FTS5 "a* OR b*" over title+content, per section, bm25-ish (lower = better).
    fts(expr) {
      const toks = expr.split(' OR ').map((t) => t.replace(/\*$/, ''));
      const rows = [];
      for (const s of songs) {
        for (const c of s.sections) {
          const ws = words(`${s.title} ${c}`);
          const tw = words(s.title);
          let score = 0;
          for (const t of toks) { if (ws.some((w) => w.startsWith(t))) score += 1; if (tw.some((w) => w.startsWith(t))) score += 2; }
          if (score) rows.push({ id: s.id, title: s.title, author: s.author, bm: -score });
        }
      }
      return rows.sort((a, b) => a.bm - b.bm).slice(0, 60);
    },
  };
})();
const titles = (rows) => rows.map((r) => (r.match ? r.match.title : `∅(${r.input})`));
const run = (txt) => matchSetList(txt, lib);

// ── cleanTitleLine ───────────────────────────────────────────────────────────
{
  const v = (l) => cleanTitleLine(l).variants;
  ok('clean: number + leader', v('1. Amazing Grace - Mary').includes('Amazing Grace'), v('1. Amazing Grace - Mary'));
  ok('clean: key', v('Amazing Grace (Key: G)')[0] === 'Amazing Grace', v('Amazing Grace (Key: G)'));
  ok('clean: key of Bb', v('Amazing Grace key of Bb')[0] === 'Amazing Grace', v('Amazing Grace key of Bb'));
  ok('clean: led by', v('Rock of Ages — led by Esther')[0] === 'Rock of Ages', v('Rock of Ages — led by Esther'));
  ok('clean: x2 + emoji', v('🎶 Holy Fire x2 🙏')[0] === 'Holy Fire', v('🎶 Holy Fire x2 🙏'));
  ok('clean: whatsapp bold', v('*Holy Fire*')[0] === 'Holy Fire', v('*Holy Fire*'));
  ok('clean: leader first', v('Mary - Rock of Ages').includes('Rock of Ages'), v('Mary - Rock of Ages'));
  ok('clean: by artist', v('Abide with Me by Henry Lyte').includes('Abide with Me'), v('Abide with Me by Henry Lyte'));
  ok('clean: segment prefix', v('Opening hymn: Holy, Holy, Holy')[0] === 'Holy, Holy, Holy', v('Opening hymn: Holy, Holy, Holy'));
  ok('clean: medley parts', cleanTitleLine('Holy Fire / River of Mercy').parts.length === 2);
}

// ── Segment headers ──────────────────────────────────────────────────────────
for (const h of ['Worship', 'PRAISE:', 'Praise Session', 'Offertory', 'Sunday 26th October', 'Slow songs', 'Praise & Worship', 'Choir ministration', '— Worship —', 'Order of service']) {
  ok(`segment header: ${h}`, isSegmentHeader(h));
}
for (const h of ['Worship the King', 'Holy Fire', 'Praise the Lord praise the Lord', 'Amazing Grace']) ok(`not segment: ${h}`, !isSegmentHeader(h));

// ── THE reported bug: grouped titles without numbers collapse to one per group ──
{
  const txt = `Praise
Holy Fire
Open the Floodgates
Ancient Gates
River of Mercy

Worship
Faithful One Forever
Great Is Thy Faithfulness
Be Thou My Vision
Abide with Me

Offering
Imela
To God Be the Glory
Crown Him with Many Crowns
Standing on the Promises
Rock of Ages`;
  const rows = run(txt);
  ok('grouped list: 13 songs found', rows.length === 13, titles(rows));
  ok('grouped list: all matched', rows.every((r) => r.match), titles(rows));
  ok('grouped list: Imela via alt title', rows[8]?.match?.title === 'Imela (Thank You)', titles(rows));
}

// ── Flat list, no blank lines, no numbers ───────────────────────────────────
{
  const rows = run('Amazing Grace\nRock of Ages\nHoly Fire\nAbide with Me');
  ok('flat list: 4 rows', rows.length === 4 && rows.every((r) => r.confidence === 'exact'), titles(rows));
}

// ── Annotated list: leaders, keys, repeats, emoji, bullets ──────────────────
{
  const txt = `PRAISE SESSION (Bro. Mike)
1. Holy Fire - Mary (Key: E)
2. Open the Floodgates x2
3) Lift up your heads O ancient gates
• Imela 🙏
- River of Mercy — led by Esther
#6 Faithful One Forever [Bb]`;
  const rows = run(txt);
  ok('annotated: 6 rows', rows.length === 6, titles(rows));
  ok('annotated: matched in order', JSON.stringify(titles(rows)) === JSON.stringify(['Holy Fire', 'Open the Floodgates', 'Ancient Gates', 'Imela (Thank You)', 'River of Mercy', 'Faithful One Forever']), titles(rows));
}

// ── First LYRIC line instead of title ───────────────────────────────────────
{
  const rows = run('When peace like a river attendeth my way\nSummer and winter and springtime and harvest\nAll to Jesus I surrender');
  ok('first lines: 3 rows', rows.length === 3, titles(rows));
  ok('first lines: correct songs', JSON.stringify(titles(rows)) === JSON.stringify(['GHS 47 - It Is Well', 'Great Is Thy Faithfulness', 'I Surrender All']), titles(rows));
}

// ── Lyric snippet over several lines stays ONE entry ────────────────────────
{
  const rows = run('Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found');
  ok('multi-line snippet: one row', rows.length === 1 && rows[0].match?.title === 'Amazing Grace', titles(rows));
}

// ── Typos ────────────────────────────────────────────────────────────────────
{
  const rows = run('Amazng Grace\nGreat is thy faithfullness\nStandin on the promise');
  ok('typos: matched', JSON.stringify(titles(rows)) === JSON.stringify(['Amazing Grace', 'Great Is Thy Faithfulness', 'Standing on the Promises']), titles(rows));
}

// ── Hymn numbers ─────────────────────────────────────────────────────────────
{
  const rows = run('GHS 12\nHymn 47\nBlessed Assurance');
  ok('hymn numbers', JSON.stringify(titles(rows)) === JSON.stringify(['GHS 12 - Blessed Assurance', 'GHS 47 - It Is Well', 'GHS 12 - Blessed Assurance']), titles(rows));
  ok('duplicate flagged', rows[2].duplicateOf === 0, rows.map((r) => r.duplicateOf));
}

// ── Medley line ──────────────────────────────────────────────────────────────
{
  const rows = run('Medley: Holy Fire / River of Mercy\nRock of Ages');
  ok('medley: split into parts', JSON.stringify(titles(rows)) === JSON.stringify(['Holy Fire', 'River of Mercy', 'Rock of Ages']), titles(rows));
}

// ── A real service message (Dec 2026): bold titles, half-typed labels, unlabelled stanzas ──
{
  const sketch = `*Lift the name on high*

Chorus: Ada Obi]
Lift, lift the name on high
Lift the name
And sing

[Verse: John Doe & Ada Obi]
Every day we
Lift our song

*The King is here*

The King is here! The King is here!
The King is here!
Let the people sing
For our King is here.

The King is here! The King is here!
The King is here!
Let the people sing
For our King is here.

Light goes out before Him
And fills up every valley;
At the sound of the King,

*Maker of days*

Verse 1]
Honour and blessing, wonder and power
Be unto the maker of days

[Verse 2]
Every voice in heaven shall tell Your glory
Oh, maker of days

Oh king
(Sing unto) Sing unto the maker of days
(None can equal) For none can equal Your worth
`;
  const { rows, ignored } = readSetList(sketch, { ...lib, index: undefined, songs: [], fts: () => [], textOf: () => '' });
  ok('real message: one row per song', JSON.stringify(rows.map((r) => r.input)) === JSON.stringify(['Lift the name on high', 'The King is here', 'Maker of days']), rows.map((r) => r.input));
  ok('real message: nothing dropped', ignored.length === 0, ignored);
  const types = (r) => r?.parsed?.sections.map((x) => x.type).join();
  ok('real message: half-typed labels still count', types(rows[0]) === 'chorus,verse' && types(rows[2]) === 'verse,verse', rows.map(types));
  ok('real message: writers are not lyrics', !/Ada|Obi|Doe/.test(JSON.stringify(rows[0]?.parsed?.sections)), rows[0]?.parsed);
  ok('real message: repeated stanza is a chorus', types(rows[1]) === 'chorus,verse' && rows[1].parsed.arrangement?.join() === '0,0,1', rows[1]?.parsed);
  ok('real message: loose stanza gets its own slide', rows[2]?.parsed?.sections[1].content.split('⁂').length === 2, rows[2]?.parsed?.sections);
  const plain = readSetList(sketch.replace(/\*/g, ''), { ...lib, index: undefined, songs: [], fts: () => [], textOf: () => '' }).rows;
  ok('real message: same without the asterisks', plain.map((r) => r.input).join('|') === rows.map((r) => r.input).join('|'), plain.map((r) => r.input));
  const known = run('*Holy Fire*\n\nHoly holy holy fire burn\nBurn holy fire in me\nLet it burn\n\nSet us ablaze\nEvery heart\n\n*Rock of Ages*\n\nRock of ages cleft for me\nLet me hide\nIn Thee');
  ok('bold headings: library songs still match', JSON.stringify(titles(known)) === JSON.stringify(['Holy Fire', 'Rock of Ages']), titles(known));
  const list = run('*Mary*\nHoly Fire\nRock of Ages\nAbide with Me\n\n*Grace*\nAmazing Grace\nCome Thou Fount\nHoly, Holy, Holy');
  ok('bold singer names over titles stay a list', list.length >= 6, titles(list));
}

// ── Choir sends FULL LYRICS for several songs, with singer names on headers ──
{
  const txt = `1. River of Mercy
Verse 1 — Mary
There is a river flowing from Your throne
Carry me deeper into Your love

Chorus — All
River of mercy wash over me

2. Faithful One Forever
Verse 1 - John
Morning comes and You are with me

Chorus
Faithful one forever You will never fail

3. Open the Floodgates
Open the floodgates of heaven`;
  const rows = run(txt);
  ok('choir lyrics: 3 songs (not one per verse)', rows.length === 3, titles(rows));
  ok('choir lyrics: right songs', JSON.stringify(titles(rows)) === JSON.stringify(['River of Mercy', 'Faithful One Forever', 'Open the Floodgates']), titles(rows));
  ok('choir lyrics: label is the title', rows[0].input === 'River of Mercy', rows[0].input);
}

// ── Unnumbered lyrics for two songs separated by blank lines ────────────────
{
  const txt = `Holy Fire
Verse 1 - Ada
Send Your holy fire burn within us
Set our hearts ablaze

Chorus
Send Your holy fire

Rock of Ages
Verse 1
Rock of ages cleft for me
Let me hide myself in Thee`;
  const rows = run(txt);
  ok('unnumbered lyrics: 2 songs', JSON.stringify(titles(rows)) === JSON.stringify(['Holy Fire', 'Rock of Ages']), titles(rows));
}

// ── Hymn with numbered stanzas stays one song ───────────────────────────────
{
  const txt = `Great Is Thy Faithfulness
1. Great is Thy faithfulness O God my Father
There is no shadow of turning with Thee
2. Summer and winter and springtime and harvest
Sun moon and stars in their courses above`;
  const rows = run(txt);
  ok('numbered stanzas: one song', rows.length === 1 && rows[0].match?.title === 'Great Is Thy Faithfulness', titles(rows));
}

// ── Title followed by its first lyric line (no blank) merges ────────────────
{
  const rows = run('Abide with Me\nAbide with me fast falls the eventide\n\nRock of Ages');
  ok('title + lyric line merge', JSON.stringify(titles(rows)) === JSON.stringify(['Abide with Me', 'Rock of Ages']), titles(rows));
}

// ── Unknown songs stay separate rows (so each can be created) ───────────────
{
  const rows = run('Holy Fire\nSome Brand New Song\nAnother Unknown Tune\nRock of Ages');
  ok('unknown titles: 4 rows', rows.length === 4, titles(rows));
  ok('unknown titles: 2 not found', rows.filter((r) => !r.match).length === 2, titles(rows));
}

// ── Unknown song pasted with lyrics → pre-parsed for "Create" ───────────────
{
  const txt = `Brand New Song
Verse 1 - Mary
Walking through the valley green
Chorus
You are good, You are kind`;
  const rows = run(txt);
  ok('unknown lyrics: one row, not found', rows.length === 1 && !rows[0].match && rows[0].confidence === 'none', titles(rows));
  ok('unknown lyrics: parsed sections', rows[0].parsed && rows[0].parsed.sections.length === 2 && rows[0].parsed.title === 'Brand New Song', rows[0].parsed);
  ok('unknown lyrics: no singer name', !/Mary/.test(JSON.stringify(rows[0].parsed?.sections)), rows[0].parsed);
}

{
  const rows = run('2. Rock of Ages\n3. Brand New Song\nVerse 1\nWalking through the valley green\nChorus\nYou are good, You are kind');
  ok('numbered unknown lyrics: title kept', rows.length === 2 && rows[1].parsed?.title === 'Brand New Song' && rows[1].parsed.sections.length === 2, rows[1]?.parsed);
}

// ── Old-format compat: numbered list with blank lines ───────────────────────
{
  const rows = run('Worship\n1. Abide with me fast falls the eventide\n\n2. Crown Him with many crowns\n\nRock of ages cleft for me');
  ok('legacy example', JSON.stringify(titles(rows)) === JSON.stringify(['Abide with Me', 'Crown Him with Many Crowns', 'Rock of Ages']), titles(rows));
}

// ── Remembered aliases (operator corrections) win, before title/fuzzy ─────
{
  const withAlias = { ...lib, aliases: [{ alias_norm: 'the river song', song_id: 19 }, { alias_norm: 'thank you song', song_id: 18 }] };
  const rows = matchSetList('1. The River Song - Mary\n2. Thank You Song (Key: G)\n3. Rock of Ages', withAlias);
  ok('aliases: matched', JSON.stringify(titles(rows)) === JSON.stringify(['River of Mercy', 'Imela (Thank You)', 'Rock of Ages']), titles(rows));
  ok('aliases: via alias, exact', rows[0].via === 'alias' && rows[0].confidence === 'exact', rows[0]);
}

// ── Input styles seen in real pastes: every one must give the same three songs ──
{
  const want = ['Rock of Ages', 'Holy Fire', 'Abide with Me'];
  const STYLES = {
    'numbers without a dot': '1 Rock of Ages\n2 Holy Fire\n3 Abide with Me',
    'roman numerals (v. is not Verse)': 'i. Rock of Ages\nii. Holy Fire\niii. Abide with Me',
    'letters': 'a) Rock of Ages\nb) Holy Fire\nc) Abide with Me',
    'keycap emoji': '1️⃣ Rock of Ages\n2️⃣ Holy Fire\n3️⃣ Abide with Me',
    'ordinals': 'First song: Rock of Ages\nSecond song: Holy Fire\nThird song: Abide with Me',
    'bold numbers': '*1.* Rock of Ages\n*2.* Holy Fire\n*3.* Abide with Me',
    'slash numbers': '1/ Rock of Ages\n2/ Holy Fire\n3/ Abide with Me',
    'checkboxes': '- [ ] Rock of Ages\n- [x] Holy Fire\n☐ Abide with Me',
    'clock times': '10:15 Rock of Ages\n10:20am - Holy Fire\n10:25 – 10:30 Abide with Me',
    'leader: title': 'Mary: Rock of Ages\nBro. Mike: Holy Fire\nPastor John: Abide with Me',
    'title, leader': 'Rock of Ages, Mary\nHoly Fire, Bro. Mike\nAbide with Me, Joy',
    'bare key': 'Rock of Ages E\nHoly Fire - Bb\n[G] Abide with Me',
    'whatsapp ios': '[12/10/2025, 14:03:22] Mary: Rock of Ages\n[12/10/2025, 14:03:40] Mary: Holy Fire\n[12/10/2025, 14:04:01] Mary: Abide with Me',
    'whatsapp android': '12/10/2025, 14:03 - Mary: Rock of Ages\n12/10/2025, 14:03 - Mary: Holy Fire\n12/10/2025, 14:04 - Mary: Abide with Me',
    'links': 'Rock of Ages https://youtu.be/abc\nHoly Fire\nhttps://www.youtube.com/watch?v=xyz\nAbide with Me',
    'spreadsheet': 'No\tSong\tKey\tLeader\n1\tRock of Ages\tE\tMary\n2\tHoly Fire\tG\tFaith\n3\tAbide with Me\tA\tJohn',
    'spreadsheet, no header': 'Rock of Ages\tE\tMary\nHoly Fire\tG\tFaith\nAbide with Me\tA\tJohn',
    'csv': 'Song,Key,Leader\nRock of Ages,E,Mary\nHoly Fire,G,Faith\nAbide with Me,A,John',
    'markdown table': '| # | Song | Key |\n|---|---|---|\n| 1 | Rock of Ages | E |\n| 2 | Holy Fire | G |\n| 3 | Abide with Me | A |',
    'one line, commas': 'Rock of Ages, Holy Fire, Abide with Me',
    'one line, label + commas': 'Praise: Rock of Ages, Holy Fire and Abide with Me',
    'one line, arrows': 'Rock of Ages → Holy Fire → Abide with Me',
    'details underneath': '1. Rock of Ages\n   Key: E\n   Leader: Mary\n2. Holy Fire\n   Key: G\n3. Abide with Me\nLed by John',
    'chatter around it': 'Good evening everyone 🙏\nHere are the songs for Sunday:\n\nRock of Ages\nHoly Fire\nAbide with Me\n\nPlease learn them before rehearsal\nGod bless you all',
    'credits and notes': 'Rock of Ages ft. Mary Jones\nHoly Fire (chorus only) [Bb] x3\nAbide with Me @ Sis. Grace',
    'by, lower case': 'rock of ages by toplady\nholy fire by someone new\nabide with me by henry lyte',
  };
  for (const [name, txt] of Object.entries(STYLES)) {
    const rows = run(txt);
    ok(`style: ${name}`, JSON.stringify(titles(rows)) === JSON.stringify(want) && rows.every((r) => r.confidence === 'exact' || r.confidence === 'high'), titles(rows));
  }
}

// Commas inside a title survive a comma list.
ok('comma list keeps "Holy, Holy, Holy" whole', JSON.stringify(titles(run('Holy, Holy, Holy, Rock of Ages, Holy Fire'))) === JSON.stringify(['Holy, Holy, Holy', 'Rock of Ages', 'Holy Fire']), titles(run('Holy, Holy, Holy, Rock of Ages, Holy Fire')));
// A lyric line with commas is not a list of songs.
ok('lyric commas do not split', run('Sun, moon and stars in their courses above').length === 1);
// Several hymn numbers on one line are several songs.
for (const t of ['GHS 12, GHS 47', 'G.H.S. 12 & G.H.S. 47', 'GHS 12, 47', 'GHS 12 and 47', 'GHS 12/47', '1. GHS 12 + GHS 47']) {
  ok(`hymn numbers on one line: ${t}`, JSON.stringify(titles(run(t))) === JSON.stringify(['GHS 12 - Blessed Assurance', 'GHS 47 - It Is Well']), titles(run(t)));
}
ok('verse numbers are not hymns', run('GHS 12, 1, 3').length === 1);
ok('a number we do not have is not dropped', run('GHS 12, GHS 999').some((r) => /999/.test(r.input)), run('GHS 12, GHS 999').map((r) => r.input));
ok('hymn number with dots', titles(run('G.H.S. 12\nG.H.S 47'))[0] === 'GHS 12 - Blessed Assurance');
ok('a known title is never swallowed by the song above', JSON.stringify(titles(run('GHS 47 (It Is Well)\nGHS 12 (Blessed Assurance)'))) === JSON.stringify(['GHS 47 - It Is Well', 'GHS 12 - Blessed Assurance']));

// What was left out is reported, never silently lost.
{
  const r = readSetList('Hi team\nRock of Ages\nKey: G\nhttps://youtu.be/abc', lib);
  ok('ignored lines reported', r.rows.length === 1 && r.ignored.length === 3, r.ignored);
}
// Songs we don't have must not come back as confident matches.
for (const t of ['I will never be ungrateful', 'The river is marching on', 'My God is a good God', 'Faithful in the morning']) {
  const r = run(t)[0];
  ok(`not confident: ${t}`, r && (r.confidence === 'low' || r.confidence === 'none'), r && [r.confidence, r.match?.title, r.via]);
}
ok('first sung line skips cues', firstLyricLine('Duet - Bolu & Mary\nVerse 1a\nWe lift our hands') === 'We lift our hands');

// ── Segmenter never yields empty units ──────────────────────────────────────
ok('segment: empty', segmentSetList('').length === 0);
ok('segment: only headers', segmentSetList('Worship\nPraise\n\nOffering').length === 0);

// ── Suggestions and near-titles ─────────────────────────────────────────────
ok('a title we do not have is not offered a song that shares one word', titles(run('Amazing Grace\nThe Promises\nHoly Fire'))[1].startsWith('∅'), titles(run('Amazing Grace\nThe Promises\nHoly Fire')));
ok('swapped letters still match, ticked', run('Abide wiht Me')[0].match?.title === 'Abide with Me' && run('Abide wiht Me')[0].confidence === 'high', run('Abide wiht Me'));
ok('lower-case list keeps every title', titles(run('rock of ages\nabdie with me\njesus paid it all')).join() === 'Rock of Ages,Abide with Me,Jesus Paid It All', titles(run('rock of ages\nabdie with me\njesus paid it all')));
ok('who is leading and a sign-off are not songs', titles(run('Sis Ada leading 🙏\n\n1. Rock of Ages\n2. Abide with Me\nGod bless you all, rehearsal 5pm sharp!!')).join() === 'Rock of Ages,Abide with Me', titles(run('Sis Ada leading 🙏\n\n1. Rock of Ages\n2. Abide with Me\nGod bless you all, rehearsal 5pm sharp!!')));
ok('title inside a sentence is found', run('Then straight into Rock of Ages')[0].match?.title === 'Rock of Ages', run('Then straight into Rock of Ages'));

console.log(`setlist-match: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
