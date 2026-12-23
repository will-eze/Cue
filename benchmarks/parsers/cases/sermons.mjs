// SYNTHETIC sermon notes, written for this benchmark. One content model per sermon:
// [title, [[heading, [lines…], [refs written on their own line…]], …]]. `refs` = every
// passage that must be found, in Cue's canonical form.
export const SERMONS = {
  tune: [
    { title: 'Walking by Faith', refs: ['2 Corinthians 5:7', 'Hebrews 11:6', 'Genesis 12:1-4', 'James 2:17', 'Romans 4:20-21'], points: [
      ['Faith Begins With Hearing', ['God spoke to Abraham before Abraham moved (Gen. 12:1-4).', 'Many people want direction, but they have not made time to listen. When did you last sit still long enough to hear?']],
      ['Faith Pleases God', ['Hebrews 11:6 tells us that without faith it is impossible to please Him.', 'It is not about how loud we pray, it is about who we trust.']],
      ['Faith Must Work', ['A faith that never moves your feet is only an opinion, see James 2:17.', 'He staggered not at the promise (Romans 4:20-21).', 'We walk by faith and not by sight, 2 Cor 5:7.']]] },
    { title: 'The God Who Restores', refs: ['Joel 2:25', 'Psalms 23:3', 'Job 42:10', '1 Peter 5:10', 'Luke 15:20-24'], points: [
      ['He Restores What Was Stolen', ['The locusts had eaten four harvests in a row, yet God promised to give back the years in Joel 2:25.', 'Nothing you have lost is beyond His reach.']],
      ['He Restores the Soul', ['David knew it well: "He restoreth my soul" (Ps 23:3).', 'A tired soul makes small problems look like giants.']],
      ['He Restores Relationships', ['The father ran to meet the boy while he was still far off, Luke 15:20-24.', 'Job prayed for his friends and the Lord turned his captivity (Job 42:10).']],
      ['He Restores for a Purpose', ['After you have suffered a while He will strengthen and settle you. 1 Pet. 5:10']]] },
    { title: 'Prayer That Changes Things', refs: ['Luke 18:1', '1 Thessalonians 5:17', 'Matthew 6:6', 'Daniel 6:10', 'Acts 12:5-7', 'Philippians 4:6-7'], points: [
      ['Pray Consistently', ['Jesus said men ought always to pray and not to faint, Luke 18:1.', 'Paul wrote the shortest instruction in the letter: pray without ceasing (1 Thess 5:17).', 'Daniel kept his window open three times a day. Daniel 6:10']],
      ['Pray Privately', ['The closet comes before the platform (Matt. 6:6).']],
      ['Pray Together', ['The church prayed and the chains fell off Peter in Acts 12:5-7.', 'There is a strength in agreement that you will not find alone.']],
      ['Pray With Thanksgiving', ['Philippians 4:6-7 puts thanksgiving right in the middle of the request.']]] },
    { title: 'Building on the Rock', refs: ['Matthew 7:24-27', '1 Corinthians 3:11', 'Psalms 127:1', 'Isaiah 28:16'], points: [
      ['Every Life Has a Foundation', ['Both men in the story built, and both men met the same storm (Matthew 7:24-27).', 'The difference was under the ground where nobody could see.']],
      ['The Foundation Is a Person', ['Other foundation can no man lay, 1 Cor. 3:11.', 'Isaiah saw it seven hundred years earlier (Isa 28:16).']],
      ['The Builder Needs the Lord', ['Except the Lord build the house they labour in vain that build it. Psalm 127:1', 'Work hard, but do not work without Him.']]] },
  ],
  held: [
    { title: 'A Heart Set on Fire', refs: ['Leviticus 6:12-13', 'Jeremiah 20:9', 'Acts 2:3-4', '2 Timothy 1:6', 'Revelation 3:15-16'], points: [
      ['The Fire Must Be Kept', ['The priest laid wood on the altar every single morning (Lev. 6:12-13).', 'Yesterday was a good day, but yesterday will not keep you warm tonight.']],
      ['The Fire Cannot Be Hidden', ['Jeremiah tried to keep quiet and could not, Jer 20:9.', 'What God puts in you will look for a way out.']],
      ['The Fire Can Be Stirred', ['Paul told a tired young pastor to stir up the gift, 2 Tim. 1:6.', 'The first believers waited, and then the tongues of fire came (Acts 2:3-4).']],
      ['The Danger of Lukewarm', ['Rev 3:15-16 is one of the hardest letters in the whole Bible.', 'Neither hot nor cold is the one place Jesus would not bless.']]] },
    { title: 'Giants Still Fall', refs: ['1 Samuel 17:45-47', '1 Samuel 17:34-37', 'Numbers 13:33', 'Ephesians 6:12', 'Romans 8:37'], points: [
      ['Know What You Are Facing', ['The spies called themselves grasshoppers in Numbers 13:33.', 'Our fight is not against flesh and blood (Eph 6:12).']],
      ['Remember Past Victories', ['David spoke about the lion and the bear before he spoke about Goliath, 1 Sam. 17:34-37.', 'Write your testimonies down, because you will need them on a bad day.']],
      ['Run in His Name', ['"I come to thee in the name of the LORD of hosts" (1 Samuel 17:45-47).', 'We are more than conquerors. Romans 8:37']]] },
    { title: 'The Ministry of Encouragement', refs: ['Acts 4:36', 'Acts 9:26-27', 'Hebrews 3:13', 'Hebrews 10:24-25', 'Proverbs 25:11'], points: [
      ['Encouragers See Potential', ['Everyone was afraid of Saul, but Barnabas took him by the hand, Acts 9:26-27.', 'His real name was Joseph (Acts 4:36), yet nobody remembers that.']],
      ['Encouragers Speak Carefully', ['A word fitly spoken is like apples of gold. Prov. 25:11', 'You can say a true thing in a way that helps nobody.']],
      ['Encouragers Show Up', ['Exhort one another daily (Heb. 3:13).', 'Hebrews 10:24-25 warns us not to give up meeting together.', 'Presence is a sermon that needs no notes.']]] },
    { title: 'Living as Salt and Light', refs: ['Matthew 5:13-16', 'Colossians 4:6', 'Philippians 2:15', 'Daniel 1:8', '1 Peter 2:12'], points: [
      ['Salt Preserves', ['Before there were fridges there was salt, and Jesus chose His picture well (Matt 5:13-16).', 'If you leave the room, does the room get worse?']],
      ['Salt Adds Flavour', ['Let your speech be always with grace, seasoned with salt, Col. 4:6.']],
      ['Light Stands Out', ['Daniel purposed in his heart before the food arrived. Dan 1:8', 'We shine as lights in the world (Phil. 2:15).']],
      ['Light Points to the Father', ['They may see your good works and glorify God, 1 Pet 2:12.', 'The aim is never that people should notice the lamp.']]] },
  ],
};
const wrap = (t, n) => { const out = []; let l = ''; for (const w of t.split(' ')) { if ((l + ' ' + w).trim().length > n) { out.push(l); l = w; } else l = (l + ' ' + w).trim(); } if (l) out.push(l); return out; };
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const wp = (t, { style, bold } = {}) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t>${esc(t)}</w:t></w:r></w:p>`;
const doc = (ps) => `<w:document><w:body>${ps.join('')}</w:body></w:document>`;
const R = ['i', 'ii', 'iii', 'iv', 'v'], RU = ['I', 'II', 'III', 'IV', 'V'];
// Each returns { text } or { docx: document.xml }.
export const STYLES = {
  tune: {
    'numbered headings': (s) => ({ text: `${s.title}\n\n${s.points.map(([h, b], i) => `${i + 1}. ${h}\n${b.join('\n')}`).join('\n\n')}` }),
    'markdown': (s) => ({ text: `# ${s.title}\n\n${s.points.map(([h, b]) => `## ${h}\n\n${b.map((x) => `- ${x}`).join('\n')}`).join('\n\n')}` }),
    'plain headings, blank lines': (s) => ({ text: `${s.title}\n\n${s.points.map(([h, b]) => `${h}\n\n${b.join('\n\n')}`).join('\n\n')}` }),
    'Word heading styles': (s) => ({ docx: doc([wp(s.title, { style: 'Title' }), ...s.points.flatMap(([h, b]) => [wp(h, { style: 'Heading1' }), ...b.map((x) => wp(x))])]) }),
    'PDF, wrapped lines, numbered': (s) => ({ text: [s.title, ...s.points.flatMap(([h, b], i) => [`${i + 1}. ${h}`, ...b.flatMap((x) => wrap(x, 62))])].join('\n') }),
    'PDF, wrapped at 58, plain headings': (s) => ({ text: [s.title, ...s.points.flatMap(([h, b]) => [h, ...b.flatMap((x) => wrap(x, 58))])].join('\n') }),
    'PDF, wrapped at 74, plain headings': (s) => ({ text: [s.title, ...s.points.flatMap(([h, b]) => [h, ...b.flatMap((x) => wrap(x, 74))])].join('\n') }),
    'PDF, wrapped at 90, plain headings': (s) => ({ text: [s.title, ...s.points.flatMap(([h, b]) => [h, ...b.flatMap((x) => wrap(x, 90))])].join('\n') }),
    'capitals and bullets': (s) => ({ text: `${s.title.toUpperCase()}\nPastor Example\n\n${s.points.map(([h, b]) => `${h.toUpperCase()}\n${b.map((x) => `• ${x}`).join('\n')}`).join('\n\n')}` }),
  },
  held: {
    'Point 1: labels': (s) => ({ text: `Sermon: ${s.title}\n\n${s.points.map(([h, b], i) => `Point ${i + 1}: ${h}\n${b.join('\n')}`).join('\n\n')}` }),
    'Word, bold headings': (s) => ({ docx: doc([wp(s.title, { bold: true }), wp(''), ...s.points.flatMap(([h, b]) => [wp(h, { bold: true }), ...b.map((x) => wp(x)), wp('')])]) }),
    'roman numerals': (s) => ({ text: `${s.title}\n\n${s.points.map(([h, b], i) => `${RU[i]}. ${h}\n   ${b.join('\n   ')}`).join('\n\n')}` }),
    'PDF, wrapped, plain headings': (s) => ({ text: [s.title, ...s.points.flatMap(([h, b]) => [h, ...b.flatMap((x) => wrap(x, 70))])].join('\n') }),
    'headings with a colon, dashes': (s) => ({ text: `${s.title}\n\n${s.points.map(([h, b]) => `${h}:\n${b.map((x) => `- ${x}`).join('\n')}`).join('\n\n')}` }),
    'Word heading 2 + numbering typed': (s) => ({ docx: doc([wp(s.title, { style: 'Heading1' }), ...s.points.flatMap(([h, b], i) => [wp(`${i + 1}. ${h}`, { style: 'Heading2' }), ...b.map((x) => wp(x, { style: 'ListParagraph' }))])]) }),
  },
};
// The three-tier Bible-study outline ("1. MAIN POINT ref / (i) sub-point – refs. prose").
export const OUTLINE = (s) => ({ text: `${s.title.toUpperCase()}\n${s.refs[0]}\n${s.points.map(([h, b], i) => `${i + 1}. ${h.toUpperCase()}\n${b.map((x, k) => `(${R[k]}) ${h} part ${k + 1} – ${x}`).join('\n')}`).join('\n')}` });
