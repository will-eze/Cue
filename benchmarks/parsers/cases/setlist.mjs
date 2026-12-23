// SYNTHETIC set lists. Songs come from the bundled hymnal plus MODERN (real titles, invented
// words). Each split has its own line styles, wrappers and hand-written lists.
export const MODERN = [
  ['Way Maker', 'You move among us here tonight\nWe bow before You now', 'Maker of the way worker of wonders'],
  ['Goodness of God', 'I love to tell of all You give\nYour kindness never ends', 'All my days You have been faithful'],
  ['Imela (Thank You)', 'Imela imela Okaka\nOnye nwe anyi', 'Thank You for all You have done'],
  ['Excess Love', 'Your love is more than I can hold\nIt overflows my soul', 'Excess love excess love'],
  ['You Are Yahweh', 'From nation to nation they call You\nYahweh is Your name', 'Alpha Omega You are Yahweh'],
  ['10,000 Reasons (Bless the Lord)', 'The morning breaks I sing again\nWhatever comes my way', 'Bless the Lord my soul and sing'],
  ['What a Beautiful Name', 'You were there before the first word\nHidden in glory now shown', 'How beautiful the name how lovely'],
  ['Build My Life', 'Worthy of all the songs we bring\nWorthy of every breath', 'I will build upon this love'],
  ['Cornerstone', 'I will not lean on lesser things\nBut wholly on His name', 'Christ alone the cornerstone holds'],
  ['Oceans (Where Feet May Fail)', 'You call me out past where I stand\nThe deep where I may fall', 'Spirit take me further than before'],
  ['Great Are You Lord', 'You give the life You are the light\nHope to every broken heart', 'Great are You our Lord we sing'],
  ['King of Kings', 'In the dark we waited long\nTill from heaven You came down', 'Praise the Father praise the Son we sing'],
  ['Living Hope', 'How wide the gap that lay between\nHow high the hill I could not climb', 'Hallelujah for the living hope'],
  ['Good Good Father', 'I have heard a thousand tales\nOf what they think You are', 'You are a good good father to me'],
  ['Reckless Love', 'Before I spoke a word You sang\nOver my life', 'O the never ending reckless love'],
  ['Graves Into Gardens', 'I searched the earth and it was bare\nNothing filled me up', 'You turn graves into gardens again'],
  ['Hosanna', 'I see the King upon the clouds\nThe whole earth shakes', 'Hosanna in the highest we shout'],
  ['Mighty to Save', 'All of us need mercy now\nLet it rain on me', 'Saviour He can move the mountain'],
  ['Here I Am to Worship', 'Light that came into the night\nOpened up my eyes', 'So here I am to bow to worship'],
  ['Shout to the Lord', 'My Jesus my Lord there is none like You\nAll of my days', 'Shout to the Lord every land'],
  ['As the Deer', 'As the deer longs for the stream\nSo I long for You', 'You alone are my desire'],
  ['Open the Eyes of My Heart', 'Open the eyes within my heart\nI want to look on You', 'High and lifted up we see'],
  ['We Bow Down', 'You are Lord of all the skies\nLord of land and sea', 'We bow down and we confess'],
  ['Agnus Dei', 'Alleluia the Almighty reigns\nLamb of God', 'Worthy is the Lamb we cry'],
  ['Draw Me Close', 'Draw me near to You tonight\nNever let me leave', 'You are all I want and need'],
  ['Lord I Lift Your Name on High', 'Lord I lift Your name up high\nHow I love to sing', 'You came from heaven to lead us'],
  ['Blessed Be Your Name', 'Blessed be Your name in the plenty\nWhere the rivers flow', 'Every blessing You pour I turn to praise'],
  ['I Am a Friend of God', 'Who am I that You would think of me\nThat You hear my call', 'I am a friend of God He says'],
  ['Nara (Praise)', 'Nara ekele mo\nReceive my thanks', 'Ekele diri Gi'],
  ['Olowogbogboro', 'The hand that reaches everywhere\nHas lifted me', 'Olowogbogboro lifts me up'],
  ['Alagbada Ina', 'Robed in fire robed in light\nNo one stands beside', 'Alagbada ina we hail'],
  ['Most High', 'Higher than the highest hill\nYou are seated there', 'Most High Most High we lift You'],
  ['Break Every Chain', 'There is power in His name today\nTo break and to set free', 'Break every chain break every chain'],
  ['Trading My Sorrows', 'I am trading in my sorrow\nI am trading in my shame', 'Yes Lord yes yes Lord'],
  ['Revelation Song', 'Worthy is the One who was slain\nHoly holy is He', 'Clothed in rainbows of living light'],
  ['How He Loves', 'He is jealous over me\nLoves like a storm', 'O how He loves us so'],
  ['This Is Amazing Grace', 'Who breaks the hold of sin and dark\nWhose love is strong', 'This is grace amazing this is love'],
  ['O Come to the Altar', 'Are you broken down inside\nWeary from the road', 'O come to the altar arms open'],
  ['No Longer Slaves', 'You unravel me with song\nWith a melody of help', 'I am no more a slave to fear'],
  ['Tremble', 'Peace bring it all to peace\nThe storms around me', 'Jesus You make the darkness tremble'],
];
// Real-sounding titles that are NOT in the library: must not be ticked as something else.
export const ABSENT = { tune: ['Jireh', 'Firm Foundation', 'Battle Belongs', 'The Blessing', 'Ebenezer Song', 'Gratitude', 'Same God', 'House of the Lord', 'Champion', 'I Speak Jesus', 'Raise a Hallelujah', 'Victory Belongs to Jesus'],
  held: ['Holy Forever', 'Praise You Anywhere', 'Promises', 'Believe For It', 'My Trust Is in You', 'Waymaker Medley of Joy', 'Yes I Will', 'Stand in Your Love', 'Glorious Day', 'Tasha Cobbs Your Spirit', 'Only You Are Holy', 'Emmanuel God With Us Forever'] };

const N1 = ['Mary', 'Bro. James', 'Sis Ada', 'Tolu', 'Pastor Femi'], N2 = ['Chidi', 'Aunty Grace', 'Min. Paul', 'Kemi', 'Deborah & Sam'];
const K = ['E', 'Bb', 'G', 'F#', 'Ab', 'C', 'Dm'];
// (title, i, pick) → line
export const LINES = {
  tune: [
    (t, i) => `${i}. ${t}`, (t, i) => `${i}) ${t}`, (t) => t, (t) => `- ${t}`, (t) => `• ${t}`,
    (t, i, p) => `${i}. ${t} - ${p(N1)}`, (t, i, p) => `${t} (${p(K)})`, (t, i, p) => `${i}. ${t} (Key: ${p(K)})`, (t, i, p) => `*${t}* - ${p(N1)} x2`,
    (t, i, p) => `${p(N1)}: ${t}`, (t) => t.toUpperCase(), (t) => t.toLowerCase(), (t, i, p) => `${i}. ${t} [${p(K)}] 72bpm`, (t) => `🎵 ${t} 🔥`,
  ],
  held: [
    (t, i) => `${i} - ${t}`, (t, i) => `(${i}) ${t}`, (t) => `“${t}”`, (t) => `➡️ ${t}`, (t, i) => `Song ${i}: ${t}`,
    (t, i, p) => `${t} — led by ${p(N2)}`, (t, i, p) => `${t} in ${p(K)}`, (t, i, p) => `${i}. ${t} | ${p(N2)} | ${p(K)}`, (t, i, p) => `_${t}_ (${p(N2)}) 2x`,
    (t, i, p) => `${p(N2)} - ${t}`, (t) => `${t}...`, (t) => t.toUpperCase() + '!', (t, i, p) => `${i}.${t} key of ${p(K)}`, (t, i, p) => `${t} ~ ${p(N2)} 🙌`,
  ],
};
// [lines of songs] → pasted text
export const WRAPS = {
  tune: [
    (l) => l.join('\n'), (l) => `PRAISE\n${l.slice(0, 3).join('\n')}\n\nWORSHIP\n${l.slice(3).join('\n')}`,
    (l) => `Good morning team, here is the list for Sunday\n\n${l.join('\n')}\n\nPlease learn them before Thursday. God bless`,
    (l) => l.join('\n\n'), (l) => `[12/10/2026, 18:22] Mary: ${l[0]}\n${l.slice(1).join('\n')}`,
  ],
  held: [
    (l) => `Sunday 14th December 2026\n${l.join('\n')}`, (l) => `*Opening Praise*\n${l.slice(0, 2).join('\n')}\n*Worship session*\n${l.slice(2, 5).join('\n')}\n*Offering*\n${l.slice(5).join('\n')}`,
    (l) => `Hello everyone 👋\nSongs for this week:\n${l.join('\n')}\nRehearsal is on Friday at 6pm\nThanks all`,
    (l) => l.join('\r\n'), (l) => `Set list (morning service)\n\n${l.join('\n\n')}\n\nhttps://youtu.be/abc123`,
  ],
};
// Hand-written: [paste, [titles in order; null = not in the library]]
const g = (n) => ({ ghs: n });
export const HAND = {
  tune: [
    ['Way maker, goodness of God and imela for praise', ['Way Maker', 'Goodness of God', 'Imela (Thank You)']],
    ['Praise medley: Hosanna / Mighty to save / Most High\nWorship: How great thou art\nOffering: count your blessings', ['Hosanna', 'Mighty to Save', 'Most High', 'How Great Thou Art', 'Count Your Blessings']],
    ['1. Waymaker\n2. 10000 reasons\n3. Oceans\n4. lord i lift ur name on high\n5. What a beautful name', ['Way Maker', '10,000 Reasons (Bless the Lord)', 'Oceans (Where Feet May Fail)', 'Lord I Lift Your Name on High', 'What a Beautiful Name']],
    ['GHS 9\nGHS 24 (Mary)\nHymn 13', [g(9), g(24), g(13)]],
    ['Opening hymn - Blessed assurance\nSpecial - Jireh\nClosing hymn - To God be the glory', ['Blessed Assurance', null, 'To God Be The Glory']],
    ['Great is thy faithfulness (hymn)\nThen straight into Goodness of God\nBuild my life - slow, start from chorus', ['Great Is Thy Faithfulness', 'Goodness of God', 'Build My Life']],
    ['Song\tKey\tLeader\nWay Maker\tE\tMary\nCornerstone\tC\tTolu\nLiving Hope\tG\tJames', ['Way Maker', 'Cornerstone', 'Living Hope']],
    ['Fast:\nTrading my sorrows (yes Lord)\nHosanna\n\nSlow:\nDraw me close to you\nHere I am to worship', ['Trading My Sorrows', 'Hosanna', 'Draw Me Close', 'Here I Am to Worship']],
    ['Turn your eyes upon Jesus → Holy holy holy → Agnus dei', ['Turn Your Eyes Upon Jesus', 'Holy, Holy, Holy', 'Agnus Dei']],
    ['1. Excess love - Mercy\n2. You are Yahweh - Steve\n3. Olowogbogboro - Nathaniel\n4. Nara - Tim', ['Excess Love', 'You Are Yahweh', 'Olowogbogboro', 'Nara (Praise)']],
  ],
  held: [
    ['Cornerstone, Living hope, King of kings', ['Cornerstone', 'Living Hope', 'King of Kings']],
    ['Worship medley - Agnus Dei + Revelation song + Holy holy holy\nThanksgiving: Excess love', ['Agnus Dei', 'Revelation Song', 'Holy, Holy, Holy', 'Excess Love']],
    ['1) Graves to gardens\n2) Reckles love\n3) Good good father\n4) open the eyes of my heart lord\n5) No longer a slave', ['Graves Into Gardens', 'Reckless Love', 'Good Good Father', 'Open the Eyes of My Heart', 'No Longer Slaves']],
    ['GHS no. 16\nG.H.S 23\nGHS #18 - Kemi', [g(16), g(23), g(18)]],
    ['Call to worship: Shout to the Lord\nAltar call: O come to the altar\nBenediction: The Blessing', ['Shout to the Lord', 'O Come to the Altar', null]],
    ['We will open with Way Maker\nAfter that Break every chain x3\nEnd on Tremble', ['Way Maker', 'Break Every Chain', 'Tremble']],
    ['| No | Song | Key |\n|---|---|---|\n| 1 | Most High | D |\n| 2 | Alagbada Ina | E |\n| 3 | How He Loves | C |', ['Most High', 'Alagbada Ina', 'How He Loves']],
    ['Praise (Chidi)\n- We bow down\n- I am a friend of God\nWorship (Kemi)\n- As the deer panteth\n- Leave it there', ['We Bow Down', 'I Am a Friend of God', 'As the Deer', 'Leave It There']],
    ['Trust and obey > Nothing but the blood > Blessed be the name', ['Trust And Obey', 'Nothing But The Blood Of Jesus', 'Blessed Be The Name']],
    ['Kemi - Great are you Lord\nSam - Blessed be your name\nPaul - This is amazing grace\nAda - Heaven came down', ['Great Are You Lord', 'Blessed Be Your Name', 'This Is Amazing Grace', 'Heaven Came Down']],
  ],
  // Written after the matcher changes were finished.
  final: [
    ['Hi all, songs for Sunday 👇\n\n1. Great are you Lord (Kemi, key of A)\n2. Way maker\n3. Blessed assurance\n4. Jireh', ['Great Are You Lord', 'Way Maker', 'Blessed Assurance', null]],
    ['praise\nhosanna in the highest\nlord i lift your name\ntrading my sorrows\n\nworship\nagnus dei\nhow great thou art', ['Hosanna', 'Lord I Lift Your Name on High', 'Trading My Sorrows', 'Agnus Dei', 'How Great Thou Art']],
    ['1. Its well with my soul\n2. What a beautiful name it is\n3. Good good father\n4. Buid my life', ['It Is Well With My Soul', 'What a Beautiful Name', 'Good Good Father', 'Build My Life']],
    ['Tolu will take Excess Love\nMary will take Cornerstone', ['Excess Love', 'Cornerstone']],
    ['Opening: GHS 22\nOffering: GHS 50\nClosing: GHS 43', [g(22), g(50), g(43)]],
    ['King of kings | C | 68bpm\nLiving hope | C | 72bpm\nReckless love | G | 83bpm', ['King of Kings', 'Living Hope', 'Reckless Love']],
    ['Reckless love / Good good father / Goodness of God', ['Reckless Love', 'Good Good Father', 'Goodness of God']],
    ['Song 1 - Tremble\nSong 2 - Same God\nSong 3 - Oceans', ['Tremble', null, 'Oceans (Where Feet May Fail)']],
    ['He touched me (in F)\nHeaven came down (in G)\nSince Jesus came into my heart (in G)', ['He Touched Me', 'Heaven Came Down', 'Since Jesus Came Into My Heart']],
    ['Imela\nNara\nOlowogbogboro\nMost high', ['Imela (Thank You)', 'Nara (Praise)', 'Olowogbogboro', 'Most High']],
    ['*WORSHIP SET*\n1️⃣ Draw me close\n2️⃣ Here I am to worship\n3️⃣ We bow down\n\nSound check 8am please', ['Draw Me Close', 'Here I Am to Worship', 'We Bow Down']],
    ['Count your blessings, Trust and obey, and Close to thee', ['Count Your Blessings', 'Trust And Obey', 'Close To Thee']],
  ],
};
