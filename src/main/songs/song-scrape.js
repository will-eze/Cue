// Online Song Finder — search the web for a song by title/artist, fetch its
// lyrics, clean them, and hand back Cue sections for an editable preview before
// the operator saves. ALL network here runs in the main process (Node `fetch`),
// so the renderer never touches a remote origin — no CSP/CORS to widen, and the
// scraped HTML is parsed where the heavier string work belongs.
//
// Providers:
//   • the search — LRCLIB and four lyric sites, asked together (SITES below). All are open to apps,
//                no key, and the words come with the results. Any of them may be down: the rest still answer.
//   • genius   — its site asks for a person, so the operator opens it in their own browser and
//                copies the lyrics (SongScrapeModal). Don't automate past that check.
//   • azlyrics — deterministic URL from artist+title; plain unlabelled lyric div.
//   • url      — fetch ANY pasted lyrics page (hymnary, hymnal.net, lyrics.com,
//                worship sites, …) and clean it with the matching/generic
//                extractor. This is how "general web search / hymn sites" is
//                covered without fragile search-engine scraping.
//
// Parsing into verses/chorus reuses parseLyricsToSections() so a scraped song
// splits exactly like file import and Paste Song.

import { parseLyricsToSections } from '../import/songs-import.js';
import { sameSong, wordPairs } from '../../shared/song-same.js';

// A realistic desktop UA — Genius/AZLyrics serve plain HTML/JSON to a browser-ish
// client but can short-circuit an obvious bot.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function httpGet(url, { json = false, timeout = 20000 } = {}) {
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': json ? 'application/json,*/*' : 'text/html,application/xhtml+xml,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  }).then((res) => {
    if (res.status === 403) throw new Error('That site only opens in a web browser. Open it there and copy the lyrics.');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return json ? res.json() : res.text();
  });
}

// ── HTML / text helpers ───────────────────────────────────────────────────────

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;|&rsquo;|&#8217;/gi, "'")
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/gi, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/gi, '&'); // ampersand last so it doesn't double-decode
}

// Turn an HTML fragment into newline-delimited plain text: <br> and block-closers
// become newlines, every other tag is dropped, entities decoded.
function htmlFragmentToText(html) {
  // Consume whitespace right after a <br>/block close: HTML treats a source newline
  // as insignificant whitespace, so "line<br>\nline" must yield ONE break, not two
  // (otherwise every lyric line comes out double-spaced). <pre> lyrics carry no <br>,
  // so their significant newlines are left untouched.
  const withBreaks = String(html || '')
    .replace(/<\s*br\s*\/?\s*>\s*/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr|blockquote)\s*>\s*/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(withBreaks);
}

// Strip site chrome and tidy whitespace so parseLyricsToSections sees clean lyric
// text. Removes Genius' contributor/translation header, "You might also like" and
// "…Embed" footer cruft, zero-width chars, and collapses blank-line runs.
export function cleanLyrics(text) {
  let t = String(text || '').replace(/​| /g, ' ');
  t = t.replace(/^[\s\S]*?\d+\s+Contributors?[\s\S]*?Lyrics/i, ''); // Genius header block
  t = t.replace(/You might also like/gi, '\n');
  t = t.replace(/\d*Embed\s*$/i, '');
  t = t.replace(/See .*?LiveGet tickets.*$/gim, '');
  return t
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Read an <meta property="…" content="…"> value, tolerant of attribute order —
// Genius (and others) emit `content="…" property="og:title"` with content FIRST,
// which an order-fixed regex misses (the title then falls back to "Untitled").
function metaProp(html, prop) {
  const p = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<meta[^>]+property=["']${p}["'][^>]+content=["']([^"']*)["']`, 'i').exec(html)
    || new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${p}["']`, 'i').exec(html);
  return m ? decodeEntities(m[1]).trim() : '';
}

// ── Search results ───────────────────────────────────────────────────────────

const plain = (t) => String(t || '').toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "SINACH | WAY MAKER - OFFICIAL VIDEO" by Sinach -> "WAY MAKER": without the artist, or what kind of recording it is.
const RECORDING = /\b(official|live|lyrics?|video|audio|visuali[sz]er|remaster(ed)?|feat\.?|ft\.?|radio edit)\b/i;
function songTitle(title, artist) {
  const parts = String(title || '').replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s[-\u2013|]\s*\S+\.(com|net|org|ng)\s*$/i, '').replace(/\s+/g, ' ') // an uploader's tags and website
    .replace(/\s*[([][^)\]]*[)\]]/g, (m) => (RECORDING.test(m) ? '' : m)).split(/\s*\|\s*|\s+[-\u2013]\s+/).filter((p) => p.trim());
  const kept = parts.filter((p, i) => plain(p) !== plain(artist) && !(i && RECORDING.test(p)));
  const name = (kept.length ? kept.join(' - ') : String(title || '')).trim(), by = String(artist || '').trim();
  const at = by.includes(' ') ? `${name} `.toLowerCase().indexOf(` ${by.toLowerCase()} `) : -1;
  return at > 0 ? name.slice(0, at) : name; // "YOU ARE YAHWEH STEVE CROWN worship trending"
}

// Unlabelled words -> the same words with [Verse], [Chorus] and [Bridge]. Blocks that share most of their lines are one
// section: the one sung most is the chorus, and another repeated one that starts after it is the bridge. A repeat takes the
// first one's words, so a singer's extra "oh" doesn't make a new slide.
export function labelSections(text) {
  const blocks = cleanLyrics(text).split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  if (blocks.length < 3 || /^\s*\[?(verse|chorus|bridge)\b/im.test(text)) return cleanLyrics(text);
  const groups = [], order = blocks.map((lines) => {
    const set = new Set(lines.map(plain));
    const same = groups.find((g) => { const both = [...set].filter((l) => g.set.has(l)).length; return both / Math.max(set.size, g.set.size) >= 0.6; });
    if (same) { same.times++; return same; }
    const g = { lines, set, times: 1, at: groups.length }; groups.push(g); return g;
  });
  const top = groups.filter((g) => g.times > 1 && g.lines.length > 1).sort((a, b) => b.times - a.times || b.lines.length - a.lines.length)[0];
  let verse = 0, bridge = 0;
  for (const g of groups) g.label = g === top ? 'Chorus' : top && g.times > 1 && g.at > top.at ? `Bridge ${++bridge}` : `Verse ${++verse}`;
  return order.map((g) => `[${g.label}]\n${g.lines.join('\n')}`).join('\n\n');
}

// This is a church's app: of two songs with the same name, the one sung to God is the one wanted.
const WORSHIP = /\b(god|lord|jesus|christ|yahweh|jehovah|yeshua|hallelujah|alleluia|hosanna|sa(?:v|vi)ou?r|messiah|holy|worship|oluwa|olorun|chineke|chukwu)\b/gi;

// Its answer -> what the window lists, best first: the window opens the first one by itself. Many people upload the same song,
// so each copy is marked on how well it fits what was typed, then on how cleanly it splits, and only the best of each is kept.
// shown: songs already on screen. They keep their places, and what comes in later goes under them.
export function pickSongs(rows, query = '', shown = []) {
  const line = plain(query), asked = new Set(line.split(' ').filter(Boolean)), seen = new Set(), out = [];
  // How many people uploaded a recording says which one is well known.
  const copy = (r) => `${plain(songTitle(r.trackName, r.artistName))}|${plain(r.artistName)}`, copies = new Map();
  for (const r of Array.isArray(rows) ? rows : []) if (r) copies.set(copy(r), (copies.get(copy(r)) || 0) + 1);
  const songs = (Array.isArray(rows) ? rows : []).filter((r) => r && !r.instrumental && String(r.plainLyrics || '').split('\n').filter((l) => l.trim()).length >= 4).map((r) => {
    const title = songTitle(r.trackName, r.artistName), has = new Set(plain(`${title} ${r.artistName}`).split(' ')), hit = [...asked].filter((w) => has.has(w)).length;
    const words = /\b(the|you|and)\b/i.test(r.plainLyrics) ? r.plainLyrics.replace(/(?<![\p{L}\p{N}'\u2019-])i(?![\p{L}\p{N}-])/gu, 'I') : r.plainLyrics; // English only: "i" is a word elsewhere
    const text = labelSections(words), sections = new Set(text.split(/\n\n/)), longest = Math.max(...[...sections].map((b) => b.split('\n').length));
    const same = plain(title.replace(/[([].*?[)\]]/g, '')) === plain(query), worship = Math.min(0.5, 0.17 * new Set((r.plainLyrics.match(WORSHIP) || []).map((w) => w.toLowerCase())).size);
    // Someone who types a line of the song wants the song with that line, whatever it is called.
    const fit = Math.max(asked.size ? hit / asked.size + (0.5 * hit) / has.size : 0, asked.size >= 4 && plain(text).includes(line) ? 1 : 0);
    const clean = (/\[Chorus\]/.test(text) ? 0.2 : 0) + (longest <= 9 ? 0.15 : 0) + (sections.size >= 2 && sections.size <= 9 ? 0.1 : 0);
    const full = !asked.size || hit === asked.size || fit === 1;
    return { full, provider: 'text', id: `${r.key || 'lrclib'}-${r.id}`, title, artist: r.artistName || '', text, url: r.url || 'lrclib.net', site: r.site || 'LRCLIB', same, mark: fit + clean + worship + 0.05 * Math.min(6, copies.get(copy(r)) - 1) - (/\b(remix|karaoke|cover|tribute|instrumental|mashup|medley)\b/i.test(`${r.trackName} ${r.artistName}`) ? 0.6 : 0) };
  });
  const kept = []; // the words of each song in the list, to know the same song from another site or singer
  const exact = songs.some((s) => s.full); // when something has every word typed, what only has some of them is noise
  for (const { mark, full, ...song } of [...shown, ...songs.sort((a, b) => b.mark - a.mark)]) {
    if (out.length === 12) break;
    if (exact && full === false) continue;
    const keys = [`${plain(song.title)}|${plain(song.artist)}`, plain(song.text)];
    if (keys.some((k) => seen.has(k))) continue;
    const pairs = wordPairs(song.text), name = plain(song.title.replace(/[([].*?[)\]]|\s[-/\u2013]\s.*$/g, '')); // "Way Maker - Acoustic"
    if (kept.some((k) => sameSong(k.pairs, pairs, k.name === name))) continue;
    keys.forEach((k) => seen.add(k)); kept.push({ pairs, name });
    out.push(song);
  }
  return out;
}

// A page on one of the lyric sites -> its words, or '' when it is an article or a list of songs.
export function postWords(html, intro = false) {
  let h = String(html || '').replace(/<(script|style|figure|audio|iframe)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ''); // never the song: download links, and advertisers hide links in the middle of a line
  if (/<br\b/i.test(h)) h = h.replace(/<\/p>/gi, '</p>\n\n'); // a paragraph is a verse; on pages without <br> it is one line
  const lines = cleanLyrics(htmlFragmentToText(h.replace(/<\/p>\n\n/g, '\u2029')).replace(/\u2029/g, '\n\n')).split('\n')
    .filter((l) => !/^(podcast|lyrics? (and|&) music|lyrics?|music|words|text|download|share|like this)\b.*[:|]|^\W*\|\W*$|https?:\/\/|^please\b.*\b(comment|favou?rite|subscribe|share)/i.test(l));
  const sung = lines.filter((l) => l.trim()), prose = sung.filter(isProse).length;
  if (sung.length - prose < 4 || prose > sung.length / 5 || sung.length > 300) return '';
  const words = cleanLyrics(lines.filter((l) => !isProse(l)).join('\n')).replace(/\n\s*\d{1,3}$/, ''); // the hymn's number again, at the foot
  return intro ? words.replace(/^[^\n]+\n\n(?=[^\n]+\n[^\n])/, '') : words; // "Here's a lively hymn that kids love!"
}

// "311 – I Would Be Like Jesus", "Capable God – Judikay", "Obinasom … Lyrics by Mercy Chinwo" -> title and artist.
export function postTitle(title, by = false) {
  let t = decodeEntities(String(title || '').replace(/<[^>]+>/g, '')).replace(/^\s*\d{1,3}\s*[-\u2013\u2014]\s*/, '').replace(/[([]\s*lyrics?\s*[)\]]/gi, '').trim();
  const said = by && /^(.+?)[\s.\u2026]*\b(?:lyrics?\s+)?by\s+(.+)$/i.exec(t), dash = /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/.exec(t);
  const [, name, artist] = said || dash || [null, t, ''];
  return { title: name.replace(/\s*\blyrics?\s*$/i, '').replace(/[\s.\u2026]+$/, '').trim(), artist: artist.replace(/\s*\blyrics?\s*$/i, '').trim() };
}

// ── Genius ────────────────────────────────────────────────────────────────────

// Remove every element flagged `data-exclude-from-selection="true"` — Genius'
// own marker for the non-lyric chrome nested INSIDE the lyrics container
// (contributor header, the "Read More" song description, inline ad slots).
function stripExcluded(html) {
  const re = /<(div|span|p|section|aside)\b[^>]*data-exclude-from-selection="true"[^>]*>/i;
  let out = html, guard = 0, m;
  while ((m = re.exec(out)) && guard++ < 200) {
    const end = balancedElementEnd(out, m.index, m[1]);
    out = end < 0
      ? out.slice(0, m.index) + out.slice(m.index + m[0].length) // unbalanced: drop just the tag
      : out.slice(0, m.index) + out.slice(end);
  }
  return out;
}

// Pull lyric text from a Genius song page. Modern pages split the lyrics across
// one-or-more <div data-lyrics-container="true">…</div> blocks; each is grabbed
// depth-aware (they nest annotation <a>/<span> + a header block) and the flagged
// non-lyric chrome is stripped before the text is reduced.
export function extractGeniusLyrics(html) {
  const containers = [];
  for (const o of String(html || '').matchAll(/<div[^>]*data-lyrics-container[^>]*>/gi)) {
    const inner = balancedInner(html, o.index, 'div');
    if (inner) containers.push(inner);
  }
  if (!containers.length) {
    const legacy = /<div class="lyrics">([\s\S]*?)<\/div>/i.exec(html);
    if (legacy) containers.push(legacy[1]);
  }
  return cleanLyrics(htmlFragmentToText(stripExcluded(containers.join('\n'))));
}

// ── AZLyrics ──────────────────────────────────────────────────────────────────

// AZLyrics slugs: lowercase, strip everything but [a-z0-9], drop a leading "the"
// from the artist. e.g. ("Hillsong United","Oceans") → /lyrics/hillsongunited/oceans.html
function azSlug(s, isArtist = false) {
  let v = String(s || '').toLowerCase();
  if (isArtist) v = v.replace(/^the\s+/, '');
  return v.replace(/[^a-z0-9]/g, '');
}

async function extractAzLyrics(artist, title) {
  const a = azSlug(artist, true);
  const t = azSlug(title);
  if (!a || !t) throw new Error('AZLyrics needs both an artist and a title.');
  const html = await httpGet(`https://www.azlyrics.com/lyrics/${a}/${t}.html`);
  // The lyric body is an unlabelled <div> right after a warning comment.
  const m = /<!--\s*Usage of azlyrics\.com[\s\S]*?-->([\s\S]*?)<\/div>/i.exec(html);
  if (!m) throw new Error('Could not locate the lyrics on the page.');
  return cleanLyrics(htmlFragmentToText(m[1]));
}

// ── Generic page extractor (any pasted lyrics URL) ────────────────────────────

// Return the inner HTML of the element whose open tag starts at `openIdx`,
// scanning depth-aware for the matching close tag (so nested <p>/<div> don't end
// the slice early). Null if no matching close is found.
function balancedInner(html, openIdx, tag) {
  const gt = html.indexOf('>', openIdx);
  if (gt < 0) return null;
  const open = new RegExp(`<${tag}\\b`, 'gi');
  const close = new RegExp(`</${tag}\\s*>`, 'gi');
  const innerStart = gt + 1;
  let depth = 1, i = innerStart;
  while (i < html.length) {
    open.lastIndex = i; close.lastIndex = i;
    const o = open.exec(html);
    const c = close.exec(html);
    if (!c) return null;
    if (o && o.index < c.index) { depth++; i = o.index + 1; }
    else { depth--; if (depth === 0) return html.slice(innerStart, c.index); i = c.index + 1; }
  }
  return null;
}

// Index just past the matching </tag> for the element opening at `openIdx`, or -1.
function balancedElementEnd(html, openIdx, tag) {
  const gt = html.indexOf('>', openIdx);
  if (gt < 0) return -1;
  const open = new RegExp(`<${tag}\\b`, 'gi');
  const close = new RegExp(`</${tag}\\s*>`, 'gi');
  let depth = 1, i = gt + 1;
  while (i < html.length) {
    open.lastIndex = i; close.lastIndex = i;
    const o = open.exec(html);
    const c = close.exec(html);
    if (!c) return -1;
    if (o && o.index < c.index) { depth++; i = o.index + 1; }
    else { depth--; if (depth === 0) return c.index + c[0].length; i = c.index + 1; }
  }
  return -1;
}

// Whole-subtree site chrome — never lyrics. Removed before extraction so their
// text (nav links, search box, "Skip to main content", footers) can't leak into
// the lyric body on a site we don't have a tuned extractor for. `head` is stripped
// too (its <title>/<meta> are read from the original HTML, not this working copy).
const CHROME_TAGS = ['head', 'nav', 'header', 'footer', 'aside', 'form', 'noscript',
  'svg', 'iframe', 'button', 'select', 'textarea', 'figure', 'dialog'];

// Class/id tokens that mark a CONTAINER as chrome (menus, related-song lists,
// share/comment widgets, field labels…). Deliberately HIGH-PRECISION: only tokens
// that almost never appear on a content/lyric wrapper. Ambiguous LAYOUT words —
// `sidebar`, `header`, `footer`, `search`, `banner` — are intentionally NOT here:
// they double as state classes ("content sidebar", "content-header"), so removing
// them by class can take the lyrics with them. Real sidebars/headers/footers are
// dropped by their SEMANTIC tags (CHROME_TAGS) and by the link-density penalty in
// scoreLyricBlock instead.
// Token-aware — `\b` honours the `-`/space separators in multi-token class lists,
// so a real lyric class like "field-name-body" is never matched. `field-label` uses
// strict boundaries (2nd alternative) so it hits only a bare "field-label" token and
// NOT Drupal's "field-label-above" modifier (which sits on the lyric body field).
const CHROME_CLASS_RE = /\b(?:nav(?:bar|igation)?|menu|breadcrumbs?|pager|pagination|masthead|cookie|consent|social|share|sharing|related|recommend(?:ed|ations?)?|comments?|disqus|advert(?:isement)?|ads?|widget|toolbar|site-(?:name|slogan|branding|logo)|skip-?link|region-(?:header|footer|sidebar))\b|(?<![\w-])field-label(?![\w-])/i;

// Containers whose class/id positively marks them as the lyric/article body. Strong
// hints (lyric-specific) outweigh content hints (a generic page/article wrapper that
// often also holds copyright/scripture/CCLI siblings we'd rather not swallow).
const STRONG_HINT_RE = /(?:class|id)\s*=\s*["'][^"']*\b(?:lyrics?|verse|song-?text|song-?lyrics|chant|hymn|field-name-body)\b[^"']*["']/i;
const CONTENT_HINT_RE = /(?:class|id)\s*=\s*["'][^"']*\b(?:entry-content|post-content|node-content|article-content|main-content)\b[^"']*["']/i;

// A line that looks like a section header (Verse / Chorus / [Bridge] …) — mirrors
// the keywords parseLyricsToSections splits on, so rewarding them favours the block
// that actually carries singable, slide-splittable lyrics.
const SECTION_HINT_RE = /^\s*[\[(]?\s*(?:verse|chorus|bridge|pre[-\s]?chorus|prechorus|refrain|tag|intro|outro|interlude|ending|coda|vamp|hook)\b/i;

// Forward-scan removal of every element whose tag is in `tags` (and its subtree),
// depth-aware and nesting-safe. One linear pass; indices never shift mid-scan.
function removeElements(html, tags) {
  const re = new RegExp(`<(${tags.join('|')})\\b`, 'gi');
  let out = '', last = 0, skipUntil = -1, m;
  while ((m = re.exec(html))) {
    if (m.index < skipUntil) continue; // already inside a dropped subtree
    const end = balancedElementEnd(html, m.index, m[1]);
    const gt = html.indexOf('>', m.index);
    const dropTo = end > 0 ? end : (gt > 0 ? gt + 1 : m.index + m[0].length);
    out += html.slice(last, m.index);
    last = dropTo; skipUntil = dropTo; re.lastIndex = dropTo;
  }
  return out + html.slice(last);
}

// Forward-scan removal of containers whose class/id matches CHROME_CLASS_RE.
function removeChromeContainers(html) {
  const re = /<(div|section|aside|ul|ol|span|table|tr)\b([^>]*)>/gi;
  let out = '', last = 0, skipUntil = -1, m;
  while ((m = re.exec(html))) {
    if (m.index < skipUntil) continue;
    const cls = (/(?:class|id)\s*=\s*["']([^"']*)["']/i.exec(m[2] || '') || [])[1];
    if (!cls || !CHROME_CLASS_RE.test(cls)) continue;
    const end = balancedElementEnd(html, m.index, m[1]);
    if (end <= 0) continue;
    out += html.slice(last, m.index);
    last = end; skipUntil = end; re.lastIndex = end;
  }
  return out + html.slice(last);
}

function stripChrome(html) {
  let h = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  h = removeElements(h, CHROME_TAGS);
  h = removeChromeContainers(h);
  return h;
}

const isProse = (l) => l.length > 140 || l.split(/\s+/).length > 22;

// Score a candidate container by how lyric-like its text is. Rewards short song
// lines and section headers; penalises link-density (nav/related lists) and long
// prose lines (song descriptions, comments). -Infinity = too small to be lyrics.
function scoreLyricBlock(innerHtml) {
  const text = cleanLyrics(htmlFragmentToText(innerHtml));
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 3) return { score: -Infinity, text, len: text.length };
  const linkCount = (innerHtml.match(/<a\b/gi) || []).length;
  let lyric = 0, headers = 0, prose = 0;
  for (const l of lines) {
    if (SECTION_HINT_RE.test(l) && l.length <= 24) { headers++; continue; }
    if (isProse(l)) prose++;
    else lyric++;
  }
  const score = lyric + headers * 5 - linkCount * 3 - prose * 4;
  return { score, text, len: text.length };
}

// Extract lyrics from an arbitrary lyrics page. Strips site chrome, then scores
// every block container and keeps the best — biased toward an explicitly hinted
// lyric/body container, and (on near-ties) toward the TIGHTEST block so it doesn't
// swallow copyright/scripture/CCLI siblings. Falls back to the whole cleaned body.
export function extractGeneric(html) {
  const cleaned = stripChrome(html);
  const re = /<(div|section|article|main|pre|td|blockquote)\b([^>]*)>/gi;
  let best = null, m;
  while ((m = re.exec(cleaned))) {
    const inner = balancedInner(cleaned, m.index, m[1]);
    if (!inner) continue;
    const s = scoreLyricBlock(inner);
    if (s.score === -Infinity) continue;
    const attrs = `<x ${m[2] || ''}>`;
    const bonus = STRONG_HINT_RE.test(attrs) ? 60 : CONTENT_HINT_RE.test(attrs) ? 20 : 0;
    const c = { ...s, score: s.score + bonus };
    // Higher score wins; near-ties (within 2) break toward the shorter block.
    if (!best || c.score > best.score || (c.score >= best.score - 2 && c.len < best.len)) best = c;
  }
  if (best && best.score > 0) {
    // Labelled lyrics inside an article: the writer's introduction is not a verse.
    const lines = best.text.split('\n');
    if (lines.filter((l) => SECTION_HINT_RE.test(l) && l.length <= 24).length < 2) return best.text;
    return lines.filter((l) => !isProse(l)).join('\n').trim();
  }
  const body = (/<body[^>]*>([\s\S]*?)<\/body>/i.exec(cleaned)?.[1]) || cleaned;
  return cleanLyrics(htmlFragmentToText(body));
}

// ── Public API ────────────────────────────────────────────────────────────────

// The sites, asked together. The four below LRCLIB run WordPress, which any app may search: another one is one more line.
// Each says yes to that in its robots.txt. Don't add a site that says no, or that asks for a person.
const SITES = [
  { key: 'lrclib', name: 'LRCLIB' },
  { key: 'glng', name: 'Gospel Lyrics NG', host: 'gospellyricsng.com' },
  { key: 'np', name: 'Nigerian Praise', host: 'www.nigerianpraises.com', by: true },
  { key: 'hymnpod', name: 'HymnPod', host: 'hymnpod.com', intro: true },
  { key: 'sda', name: 'SDA Hymnal', host: 'sdahymnals.com' },
];
const WAIT = 4000;   // a site that hasn't answered by then is treated as down
const REST = 60000;  // and isn't asked again for a minute, so one dead site can't slow every song in a list
const FIRST = 1500;  // results are shown once all have answered, or after this long with whatever is in
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

// One question at a time for each site: they refuse apps that ask too fast, and say how long to wait. A pasted list
// waits that long (patient). Someone looking at the screen doesn't.
function ask(site, url, { signal, patient }) {
  const answer = (site.queue || Promise.resolve()).then(async () => {
    for (let n = 0; ; n++) {
      signal?.throwIfAborted();
      const res = await fetch(url, { headers: { 'User-Agent': 'SongFinder/1.0', Accept: 'application/json' }, signal: AbortSignal.any([AbortSignal.timeout(WAIT), ...(signal ? [signal] : [])]) });
      if (res.ok) return res.json(); // a wifi login page is not JSON, so it counts as no answer
      const s = Number(res.headers.get('retry-after')) || 2;
      if (res.status !== 429 || n === 2 || (!patient && s > 1)) throw Object.assign(new Error(`HTTP ${res.status}`), { rest: res.status === 429 ? s * 1000 : REST });
      await pause(Math.min(10, s) * 1000);
    }
  });
  site.queue = answer.catch(() => {}).then(() => pause(300));
  return answer;
}

async function askSite(site, q, how) {
  if (!site.host) {
    // Asked twice, because a title like "Oceans" alone brings back pop songs only.
    const url = (t) => `https://lrclib.net/api/search?q=${encodeURIComponent(t)}`, first = await ask(site, url(q), how);
    if (!Array.isArray(first)) throw new Error('Not an answer');
    const second = await ask(site, url(`${q} worship`), how).catch(() => []);
    return [...first, ...(Array.isArray(second) ? second : [])];
  }
  const posts = await ask(site, `https://${site.host}/wp-json/wp/v2/posts?search=${encodeURIComponent(plain(q))}&per_page=8&_fields=id,title,content`, how);
  if (!Array.isArray(posts)) throw new Error('Not an answer');
  // They look through whole pages, so most of what comes back only mentions the words: keep the ones that are that song.
  const line = plain(q), asked = line.split(' ');
  return posts.map((p) => {
    const { title, artist } = postTitle(p?.title?.rendered, site.by), has = plain(`${title} ${artist}`).split(' '), words = /^\d+\b.*\b(songs?|music|videos?)\b/i.test(title) ? '' : postWords(p?.content?.rendered, site.intro); // not "26 praise songs"
    const named = asked.every((w, i) => has.includes(w) || (i === asked.length - 1 && has.some((x) => x.startsWith(w))));
    return words && (named || (asked.length >= 4 && plain(words).includes(line))) ? { id: p.id, key: site.key, site: site.name, url: site.host, trackName: title, artistName: artist, plainLyrics: words } : null;
  }).filter(Boolean);
}

export const OFFLINE = 'Can\u2019t search online right now. Your library still works.';
const answers = new Map(); // the last searches, so going back a letter asks nobody

// Search everywhere for "title" or "title artist". -> { songs, best first, missed: names of sites that didn't answer }.
// onPart(songs) shows what is in so far. Throws OFFLINE when no site answered: that is not the same as "no matches".
export async function searchSongs(query, { signal, patient, again, onPart } = {}) {
  const q = String(query || '').trim(), key = plain(q);
  if (!key) return { songs: [], missed: [] };
  if (answers.has(key)) return answers.get(key);
  const now = Date.now();
  if (again || SITES.every((s) => s.rest > now)) SITES.forEach((s) => { s.rest = 0; });
  const rows = new Map(), missed = []; let shown = [], due = false, left = SITES.length;
  const show = () => { shown = pickSongs([...rows.values()], q, shown); return shown; };
  const timer = setTimeout(() => { due = true; if (left && show().length) onPart?.(shown); }, FIRST);
  await Promise.all(SITES.map(async (site) => {
    try {
      if (site.rest > now) throw null;
      for (const r of await askSite(site, q, { signal, patient })) if (r) rows.set(`${site.key} ${r.id}`, r);
    } catch (e) {
      if (signal?.aborted) return;
      missed.push(site.name);
      if (e) site.rest = Date.now() + (e.rest || REST);
    } finally {
      left--;
      if (due && left && !signal?.aborted) { const n = shown.length; if (show().length > n) onPart?.(shown); }
    }
  })).finally(() => clearTimeout(timer));
  signal?.throwIfAborted();
  if (missed.length === SITES.length) throw new Error(OFFLINE);
  const found = { songs: show(), missed };
  if (!missed.length) { answers.set(key, found); if (answers.size > 40) answers.delete(answers.keys().next().value); }
  return found;
}

// For a pasted set list: the songs found for one title, split and ready to look at. `same` marks the ones with that very title.
// "Way Maker - Mary": only the title is sent. The name is usually who sings it on Sunday, but if it is the artist, theirs comes first.
export async function findSongs(line, how = {}) {
  const [title, ...rest] = String(line || '').split(/\s+[-\u2013\u2014|]\s+/), by = new Set(plain(rest.join(' ')).split(' ').filter((w) => w.length > 2));
  const theirs = (s) => plain(s.artist).split(' ').some((w) => by.has(w));
  const { songs, missed } = await searchSongs(title, { patient: true, ...how }), out = [];
  for (const { id, same, site, ...song } of [...songs].sort((a, b) => b.same - a.same || theirs(b) - theirs(a)).slice(0, 6)) try { out.push({ ...(await fetchLyrics(song)), id, same, site }); } catch { /* words that don't split */ }
  return { songs: out, missed };
}

// Fetch + clean + parse one candidate (or a pasted URL) into an editable preview.
// Shapes: {provider:'text', text, title, artist} | {provider:'genius', url} | {provider:'azlyrics', artist, title} |
//          {provider:'url', url} | {provider:'genius'|'url', url, artist, title}.
export async function fetchLyrics(candidate = {}) {
  const { provider } = candidate;
  let lyrics = '';
  let title = candidate.title || '';
  let author = candidate.artist || '';
  let source = candidate.url || '';

  if (provider === 'text') {
    // Network-free re-parse: the operator edited the lyrics in the preview, so
    // re-clean + re-split the supplied text (same pipeline) on Save.
    lyrics = cleanLyrics(candidate.text || '');
  } else if (provider === 'azlyrics') {
    lyrics = await extractAzLyrics(candidate.artist, candidate.title);
    source = `https://www.azlyrics.com/lyrics/${azSlug(candidate.artist, true)}/${azSlug(candidate.title)}.html`;
  } else {
    const url = candidate.url;
    if (!url || !/^https?:\/\//i.test(url)) throw new Error('A valid http(s) URL is required.');
    const html = await httpGet(url);
    if (/genius\.com/i.test(url)) {
      lyrics = extractGeniusLyrics(html);
      if (!title) {
        // Genius og:title is reliably "Artist – Title" (en-dash) — split so a pasted
        // URL fills the author too, matching what the search path already provides.
        const og = metaProp(html, 'og:title').replace(/\s+Lyrics\s*$/i, '').trim();
        const parts = og.split(/\s+–\s+/);
        if (parts.length >= 2) { author = author || parts[0].trim(); title = parts.slice(1).join(' – ').trim(); }
        else title = og;
      }
    } else if (/azlyrics\.com/i.test(url)) {
      const m = /<!--\s*Usage of azlyrics\.com[\s\S]*?-->([\s\S]*?)<\/div>/i.exec(html);
      lyrics = m ? cleanLyrics(htmlFragmentToText(m[1])) : extractGeneric(html);
    } else {
      lyrics = extractGeneric(html);
      if (!title) {
        const og = metaProp(html, 'og:title');
        let t = og || decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '');
        // Sites stuff junk into og:title/<title> ("SONG Lyrics - ARTIST | Site.net").
        // Two low-risk cuts: drop a "| Site" segment, and everything from a "Lyrics"
        // marker onward. Only the <title> fallback also cuts a trailing "- Site".
        t = t.replace(/\s*[|·•].*$/, '').replace(/\s+lyrics\b[\s\S]*$/i, '');
        if (!og) t = t.replace(/\s*[-–].*$/, '');
        title = t.trim();
      }
    }
  }

  if (!lyrics || lyrics.replace(/\s/g, '').length < 12) {
    throw new Error('No lyrics could be extracted from that page.');
  }

  // "Title Lyrics" / a trailing artist suffix sneaks in from <title> tags — tidy.
  // Also drop a trailing breadcrumb separator ("Amazing Grace >", "Song |").
  title = String(title || '').replace(/\s+Lyrics\s*$/i, '').replace(/\s*[>|•·]+\s*$/, '').trim();
  // Many pages print the song title as the first line of the lyric body; once it's
  // become our title, drop that leading duplicate so it doesn't make a junk slide.
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (title) {
    const lines = lyrics.split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    if (i < lines.length && norm(lines[i]) === norm(title)) {
      lines.splice(0, i + 1);
      lyrics = lines.join('\n').replace(/^\n+/, '');
    }
  }

  const { sections, arrangement, copyright, author: writer } = parseLyricsToSections(lyrics, { title });
  if (!sections.length) throw new Error('Lyrics were found but could not be split into sections.');
  title = title || 'Untitled';
  return { title, author: author || writer || null, copyright: copyright || null, sections, arrangement, source, raw: lyrics };
}
