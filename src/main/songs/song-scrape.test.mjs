// Unit tests for the lyric scraper's offline pieces (HTML extraction, cleaning,
// section parsing of a re-parsed edit). No network.
//   node --experimental-detect-module src/main/songs/song-scrape.test.mjs
import { extractGeniusLyrics, extractGeneric, cleanLyrics, fetchLyrics, searchSongs, findSongs, pickSongs, labelSections, postWords, postTitle, OFFLINE } from './song-scrape.js';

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
    if (!/lrclib/.test(url)) return Response.json([]);
    if (!refused++) return new Response('slow down', { status: 429, headers: { 'retry-after': '0.01' } });
    asked.push(new URL(url).searchParams.get('q'));
    return Response.json([{ id: 1, trackName: 'Oceans', artistName: 'Pop Band', plainLyrics: 'salt and sand\nin my hair\n\nsummer sun\nwarm air' }, { id: 2, trackName: 'Oceans (Where Feet May Fail)', artistName: 'Hillsong United', plainLyrics: words }, { id: 3, trackName: 'Oceans Will Part', artistName: 'Hillsong', plainLyrics: 'If my heart has one ambition\nif my soul\n\none goal to seek\nthat is You Lord' }]);
  };
  const { songs: found, missed } = await findSongs('oceans');
  const { songs: named } = await findSongs('Oceans - Pop Mary');
  globalThis.fetch = real;
  ok('a singer after the title is not sent; an artist there comes first', asked.length === 2 && named[0].author === 'Pop Band');
  ok('waits when told to, then asks for the worship version too', asked.join() === 'oceans,oceans worship');
  ok('the worship song of that name comes first, near names are marked', found[0].id === 'lrclib-2' && found[0].same && found[0].sections.length === 2 && found.find((s) => s.id === 'lrclib-3').same === false);
  ok('a refused search says so, never "no matches"', said === OFFLINE && !missed.length);
}

{
  const words = 'I love You Lord\nYour mercy never fails me\n\nAll my life\nYou have been faithful', run = words.replace('\n\n', '\n');
  const row = (id, trackName, artistName, plainLyrics, instrumental = false) => ({ id, trackName, artistName, plainLyrics, instrumental });
  const got = pickSongs([row(1, 'Goodness of God', 'Bethel Music', run), row(2, 'Goodness of God', 'Bethel Music', words), row(3, 'Goodness Of God!', 'bethel music', `${words}\nextra`), row(4, 'Goodness of God (Live)', 'Bethel', words), row(5, 'Goodness of God', 'Karaoke', '', true), row(6, 'Other', 'Someone', 'a different song\nwith its own words\n\nabout the Lord\nand His goodness'), null]);
  ok('one copy of each song, the one with blank lines, no instrumentals', got.map((g) => g.id).join() === 'lrclib-2,lrclib-6');
  const title = (t, a) => pickSongs([row(9, t, a, words)])[0].title;
  ok('tidy titles', title('SINACH | WAY MAKER - OFFICIAL VIDEO', 'SINACH') === 'WAY MAKER' && title('Leeland - Way Maker (Official Live Video)', 'Leeland') === 'Way Maker' && title('10,000 Reasons (Bless the Lord)', 'Matt Redman') === '10,000 Reasons (Bless the Lord)' && title('Alive', 'Alive') === 'Alive' && title('Live Like That', 'Sidewalk Prophets') === 'Live Like That');
  const song = 'one line\ntwo line\n\nsing it out\nsing it loud\nsing it now\n\nthree line\nfour line\n\nsing it out\nsing it loud\nsing it now oh\n\nmy bridge\ngoes here\n\nmy bridge\ngoes here\n\nsing it out\nsing it loud\nsing it now';
  const lab = await fetchLyrics({ provider: 'text', title: 'X', text: labelSections(song) });
  ok('works out the chorus, the bridge and the order', lab.sections.map((x) => x.type).join() === 'verse,chorus,verse,bridge' && lab.arrangement.join() === '0,1,2,1,3,3,1' && !/oh/.test(lab.sections[1].content));
  ok('labels already there are left alone', labelSections('[Chorus]\na b\nc d\n\ne f\n\ng h').startsWith('[Chorus]'));
  ok('an uploader’s tags and website go', title('YOU ARE YAHWEH STEVE CROWN  #worship #trending', 'Steve Crown') === 'YOU ARE YAHWEH' && title('YOU ARE YAHWEH STEVE CROWN worship trending', 'STEVE CROWN') === 'YOU ARE YAHWEH' && title('Yahweh (You Are Able) - Kingdomboiz.com', 'Ada') === 'Yahweh (You Are Able)' && title('Steve Crown', 'Steve Crown') === 'Steve Crown');
  ok('the best match comes first', pickSongs([row(1, 'Oceans (Hillsong United Remix)', 'FOA', song), row(2, 'Oceans', 'Hillsong United', words)], 'oceans hillsong united')[0].id === 'lrclib-2');
  const small = (t) => pickSongs([row(1, 'T', 'A', t)])[0].text;
  ok('a lone i is a capital, in English only', small("when i sing\ni'm with you\nli i-da\nthe end") === "when I sing\nI'm with you\nli i-da\nthe end" && small('i ragazzi\nvanno\ncon\ni fiori').startsWith('i ragazzi'));
  ok('a strange answer is no songs', pickSongs({ error: 1 }).length === 0);
  const p = await fetchLyrics(got[0]); ok('its words split at the blank line', p.sections.length === 2 && p.title === 'Goodness of God');
  const g = await fetchLyrics({ provider: 'text', title: 'Way Maker', artist: 'Sinach', text: '[Verse 1: Sinach]\nYou are here\nMoving in our midst\n\n[Chorus]\nWay maker\nMiracle worker\n\n[Verse 2]\nYou are here\nTouching every heart' });
  ok('copied Genius lyrics keep their labels', g.sections.map((x) => x.type).join() === 'verse,chorus,verse' && !/Sinach/.test(g.sections[0].content));
}

// ── Five sites at once ───────────────────────────────────────────────────────
{
  const real = globalThis.fetch, hymn = 'My faith looks up to Thee\nThou Lamb of Calvary\n\nMay Thy rich grace impart\nStrength to my fainting heart';
  const lrc = (title, words, artist = 'A') => [{ id: 1, trackName: title, artistName: artist, plainLyrics: words }];
  const post = (title, words, id = 7) => [{ id, title: { rendered: title }, content: { rendered: words.split('\n\n').map((v) => `<p>${v.replace(/\n/g, '<br />\n')}</p>`).join('\n') } }];
  const net = (sites) => { globalThis.fetch = async (url, { signal } = {}) => {
    const to = Object.keys(sites).find((k) => url.includes(k)), a = to ? sites[to] : [];
    if (a === 'hang') return new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
    if (a instanceof Error) throw a;
    return typeof a === 'string' ? new Response(a, { headers: { 'content-type': 'text/html' } }) : Response.json(a);
  }; };
  const search = (q, how) => searchSongs(q, { again: true, ...how }).then((r) => r, (e) => ({ error: e.message }));

  net({ lrclib: lrc('My Faith Looks Up', hymn), 'gospellyricsng': post('My Faith Looks Up &#8211; Choir', hymn.toUpperCase()), sdahymnals: post('517 &#8211; My Faith Looks Up', `${hymn}\n\n517`) });
  let r = await search('my faith looks up'); ok('one song on three sites is shown once', r.songs.length === 1 && !r.missed.length);
  net({ lrclib: new TypeError('fetch failed'), hymnpod: post('My Hope', hymn) });
  r = await search('my hope'); ok('one site down: the others still answer, and it says who didn\u2019t', r.songs[0].site === 'HymnPod' && r.missed.join() === 'LRCLIB');
  net({ lrclib: [], nigerian: '<html>Sign in to the church wifi</html>', gospel: { code: 'error' } });
  r = await search('no such song'); ok('a wifi login page or an error is a site that didn\u2019t answer, not lyrics', r.songs.length === 0 && r.missed.length === 2);
  net(Object.fromEntries(['lrclib', 'gospel', 'nigerian', 'hymnpod', 'sda'].map((k) => [k, '<html>Sign in</html>'])));
  r = await search('no network'); ok('all of them down is "can\u2019t search", never "no matches"', r.error === OFFLINE);
  net({ lrclib: lrc('Back Again', hymn) }); r = await searchSongs('back again'); ok('when all were down, the next search asks them all again', r.songs.length === 1 && !r.missed.length);

  const parts = [], t0 = Date.now(), alive = setInterval(() => {}, 100);
  net({ lrclib: 'hang', gospel: post('Late Song &#8211; Singer', hymn) });
  r = await search('late song', { onPart: (songs) => parts.push([songs.length, Date.now() - t0]) }); const took = Date.now() - t0;
  ok('a site that never answers costs four seconds, and the rest is on screen before that', parts[0][0] === 1 && parts[0][1] < 2000 && took < 4600 && r.missed.join() === 'LRCLIB');
  const t1 = Date.now(); r = await searchSongs('other song'); ok('it is then left alone for a while', Date.now() - t1 < 1000 && r.missed.join() === 'LRCLIB');
  const stop = new AbortController(); net({ lrclib: 'hang' }); setTimeout(() => stop.abort(), 50);
  const t2 = Date.now(); r = await search('typed on', { signal: stop.signal }); ok('typing on drops the old search at once', r.error && r.error !== OFFLINE && Date.now() - t2 < 400);
  clearInterval(alive); globalThis.fetch = real;

  const song = (id, title, text) => ({ provider: 'text', id, title, artist: '', text });
  const late = pickSongs([{ id: 2, trackName: 'Late', artistName: 'B', plainLyrics: `${hymn}\nholy Lord Jesus` }], 'late', [song('x', 'First', 'a b\nc d\ne f\ng h')]);
  ok('what comes in late goes under what is on screen', late.map((s) => s.id).join() === 'x,lrclib-2');
  net({ gospel: post('Faith Song &#8211; Choir', hymn), nigerian: post('26 praise songs', hymn) }); r = await search('may thy rich grace impart');
  ok('a line of the song finds it, but not a list of songs', r.songs.length === 1 && r.songs[0].title === 'Faith Song' && r.songs[0].artist === 'Choir'); globalThis.fetch = real;

  ok('hidden advert links are taken out of the words', postWords('<p>I sing your <a href="x" style="color:inherit">ghostwriter erfahrungen</a><br />\nline two<br />line three</p>\n<p>line four<br />line five</p>') === 'I sing your\nline two\nline three\n\nline four\nline five');
  ok('an article is not a song', postWords(`<p>${'This hymn writer was born in England and wrote a great many hymns that are still sung in churches all over the world today. '.repeat(2)}</p>`.repeat(6)) === '');
  ok('titles', postTitle('311 &#8211; I Would Be Like Jesus').title === 'I Would Be Like Jesus' && postTitle('Obinasom &#8230; Lyrics by Mercy Chinwo', true).artist === 'Mercy Chinwo' && postTitle('Saved By Grace').title === 'Saved By Grace');
  const ss = await fetchLyrics({ provider: 'text', title: 'How Great', text: 'How Great\n\nVerse 1\nLa la\nlo lo\n\nChorus 1\nSing it\nloud\n\nJohn Smith | Mary Jones\nCCLI Song # 1234567\n\u00a9 2004 Some Music' });
  ok('words copied from SongSelect keep their writer and CCLI number', ss.author === 'John Smith | Mary Jones' && /CCLI 1234567/.test(ss.copyright) && ss.sections.length === 2);
}

console.log(`\nsong-scrape: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
