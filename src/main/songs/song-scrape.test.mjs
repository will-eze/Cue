// Unit tests for the lyric scraper's offline pieces (HTML extraction, cleaning,
// section parsing of a re-parsed edit). No network.
//   node --experimental-detect-module src/main/songs/song-scrape.test.mjs
import { extractGeniusLyrics, extractGeneric, cleanLyrics, fetchLyrics, searchSongs, findSongs, pickSongs, labelSections } from './song-scrape.js';

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`); } };

// ── Genius lyric-container extraction ─────────────────────────────────────────
{
  const html = `
    <html><body>
    <div data-lyrics-container="true">[Verse 1]<br>Amazing grace how sweet the sound<br>That saved a wretch like me<br><br>[Chorus]<br>How great is our God</div>
    <div class="Lyrics__Footer">stuff</div>
    </body></html>`;
  const text = extractGeniusLyrics(html);
  ok('genius keeps [Verse 1] header', /\[Verse 1\]/.test(text));
  ok('genius keeps lyric line', /Amazing grace how sweet the sound/.test(text));
  ok('genius <br> became newlines', /sound\nThat saved/.test(text));
}

// ── cleaning removes site chrome ──────────────────────────────────────────────
{
  const dirty = '7 ContributorsTranslationsEspañolOceans LyricsYou will call me out upon the waters\n\n12Embed';
  const clean = cleanLyrics(dirty);
  ok('strips contributor header', !/Contributors/.test(clean));
  ok('strips Embed footer', !/Embed/.test(clean));
  ok('keeps the actual lyric', /call me out upon the waters/.test(clean));
}

// ── generic extractor finds a hinted lyric container ──────────────────────────
{
  const html = `<html><body><div class="song-lyrics"><p>Be thou my vision</p><p>O Lord of my heart</p></div></body></html>`;
  const text = extractGeneric(html);
  ok('generic finds hinted lyrics', /Be thou my vision/.test(text) && /O Lord of my heart/.test(text));
}

// ── text re-parse path (the Save flow) → Cue sections ─────────────────────────
{
  const res = await fetchLyrics({
    provider: 'text',
    title: 'Test Song',
    artist: 'Tester',
    text: '[Verse 1]\nLine one\nLine two\n\n[Chorus]\nWe sing\nYou reign',
  });
  ok('returns title/author', res.title === 'Test Song' && res.author === 'Tester');
  ok('parsed into 2+ sections', res.sections.length >= 2);
  ok('chorus section typed', res.sections.some((s) => s.type === 'chorus'));
  ok('verse content preserved', res.sections.some((s) => /Line one/.test(s.content)));
}

{
  const t = extractGeneric('<html><body><div class="post-content"><p>This hymn has been loved by churches for many years, and in this post we share the full words so that your choir can learn it before Sunday morning.</p><p>Verse 1<br>Line one here<br>Line two here</p><p>Chorus<br>Sing it out<br>Sing it loud</p></div></body></html>');
  ok('blog introduction is not lyrics', !/churches/.test(t) && /^Verse 1/.test(t));
}

{
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('no', { status: 403 });
  const said = await searchSongs('Amazing Grace').then((r) => JSON.stringify(r), (e) => e.message);
  const words = 'Spirit lead me\nwhere my trust\n\nwithout borders\nLord my Saviour', asked = []; let refused = 0;
  globalThis.fetch = async (url) => {
    if (!refused++) return new Response('slow down', { status: 429, headers: { 'retry-after': '0.01' } });
    asked.push(new URL(url).searchParams.get('q'));
    return Response.json([{ id: 1, trackName: 'Oceans', artistName: 'Pop Band', plainLyrics: 'salt and sand\nin my hair\n\nsummer sun\nwarm air' }, { id: 2, trackName: 'Oceans (Where Feet May Fail)', artistName: 'Hillsong United', plainLyrics: words }, { id: 3, trackName: 'Oceans Will Part', artistName: 'Hillsong', plainLyrics: `${words}\nGod Jesus` }]);
  };
  const found = await findSongs('oceans');
  const named = await findSongs('Oceans - Pop Mary');
  globalThis.fetch = real;
  ok('a singer after the title is not sent; an artist there comes first', asked.splice(2).join() === 'Oceans,Oceans worship' && named[0].author === 'Pop Band');
  ok('waits when told to, then asks for the worship version too', asked.join() === 'oceans,oceans worship');
  ok('the worship song of that name comes first, near names are marked', found[0].id === 'lrclib-2' && found[0].same && found[0].sections.length === 2 && found.find((s) => s.id === 'lrclib-3').same === false);
  ok('a refused search says so, never "no matches"', /reach the lyrics service/.test(said));
}

{
  const words = 'I love You Lord\nYour mercy never fails me\n\nAll my life\nYou have been faithful', run = words.replace('\n\n', '\n');
  const row = (id, trackName, artistName, plainLyrics, instrumental = false) => ({ id, trackName, artistName, plainLyrics, instrumental });
  const got = pickSongs([row(1, 'Goodness of God', 'Bethel Music', run), row(2, 'Goodness of God', 'Bethel Music', words), row(3, 'Goodness Of God!', 'bethel music', `${words}\nextra`), row(4, 'Goodness of God (Live)', 'Bethel', words), row(5, 'Goodness of God', 'Karaoke', '', true), row(6, 'Other', 'Someone', `${run}\nmore`), null]);
  ok('one copy of each song, the one with blank lines, no instrumentals', got.map((g) => g.id).join() === 'lrclib-2,lrclib-6');
  const title = (t, a) => pickSongs([row(9, t, a, words)])[0].title;
  ok('tidy titles', title('SINACH | WAY MAKER - OFFICIAL VIDEO', 'SINACH') === 'WAY MAKER' && title('Leeland - Way Maker (Official Live Video)', 'Leeland') === 'Way Maker' && title('10,000 Reasons (Bless the Lord)', 'Matt Redman') === '10,000 Reasons (Bless the Lord)' && title('Alive', 'Alive') === 'Alive' && title('Live Like That', 'Sidewalk Prophets') === 'Live Like That');
  const song = 'one line\ntwo line\n\nsing it out\nsing it loud\nsing it now\n\nthree line\nfour line\n\nsing it out\nsing it loud\nsing it now oh\n\nmy bridge\ngoes here\n\nmy bridge\ngoes here\n\nsing it out\nsing it loud\nsing it now';
  const lab = await fetchLyrics({ provider: 'text', title: 'X', text: labelSections(song) });
  ok('works out the chorus, the bridge and the order', lab.sections.map((x) => x.type).join() === 'verse,chorus,verse,bridge' && lab.arrangement.join() === '0,1,2,1,3,3,1' && !/oh/.test(lab.sections[1].content));
  ok('labels already there are left alone', labelSections('[Chorus]\na b\nc d\n\ne f\n\ng h').startsWith('[Chorus]'));
  ok('the best match comes first', pickSongs([row(1, 'Oceans (Hillsong United Remix)', 'FOA', song), row(2, 'Oceans', 'Hillsong United', words)], 'oceans hillsong united')[0].id === 'lrclib-2');
  const small = (t) => pickSongs([row(1, 'T', 'A', t)])[0].text;
  ok('a lone i is a capital, in English only', small("when i sing\ni'm with you\nli i-da\nthe end") === "when I sing\nI'm with you\nli i-da\nthe end" && small('i ragazzi\nvanno\ncon\ni fiori').startsWith('i ragazzi'));
  ok('a strange answer is no songs', pickSongs({ error: 1 }).length === 0);
  const p = await fetchLyrics(got[0]); ok('its words split at the blank line', p.sections.length === 2 && p.title === 'Goodness of God');
  const g = await fetchLyrics({ provider: 'text', title: 'Way Maker', artist: 'Sinach', text: '[Verse 1: Sinach]\nYou are here\nMoving in our midst\n\n[Chorus]\nWay maker\nMiracle worker\n\n[Verse 2]\nYou are here\nTouching every heart' });
  ok('copied Genius lyrics keep their labels', g.sections.map((x) => x.type).join() === 'verse,chorus,verse' && !/Sinach/.test(g.sections[0].content));
}

console.log(`\nsong-scrape: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
