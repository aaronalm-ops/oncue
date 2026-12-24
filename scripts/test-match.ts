/**
 * Song title matching checks. Titles are real ones from past charts and the
 * library wherever possible. Run: npm run test:match
 */
import { dropClashingLinks, linkServiceSongs } from '../src/lib/chords/link-service-songs'
import { displayTitle, linkClashes, matchTitle, suggestSongs } from '../src/lib/chords/match-title'

let failures = 0
let count = 0
function eq(actual: unknown, expected: unknown, msg: string) {
  count++
  const ok = actual === expected
  console.log(`  ${ok ? 'ok' : 'FAIL'} ${msg}${ok ? '' : `  (got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)})`}`)
  if (!ok) failures++
}
const lib = (...titles: string[]) => titles.map((title, i) => ({ id: String(i), title }))
const hit = (chart: string, l: ReturnType<typeof lib>) => {
  const m = matchTitle(chart, l)
  return m ? `${m.rule}: ${m.song.title}` : null
}

const LIB = lib(
  'Who is this King?', 'O Praise the Name', 'Oh the Blood of Jesus', 'Glorify Thy Name', 'What a beautiful name',
  'Hosanna (Praise Is Rising)', 'Great and Mighty Is He', 'To God be the glory', 'To God be the Glory (My Tribute)',
  'His name is Jesus', 'His name is Jesus (There is no other name)', 'Mighty is Our God', 'Shout To The Lord',
  'Nothing But The Blood', 'Nothing but the Blood', 'Shout To The Lord (Breaks the Heavy Yoke)', '10000 Reasons',
  'Majesty, Worship His Majesty', 'You Are Good', 'You are God alone', 'Praise Him', 'Holy Forever', 'Forever',
  'I will exalt You O Lord', 'Jesus paid it all', 'Praise', 'What a Mighty God we serve',
)

console.log('\nthe two titles that started this')
eq(hit('O Praise the Name (Chorus only)', LIB), 'bracket: O Praise the Name', 'O Praise the Name (Chorus only)')
eq(matchTitle('Nothing but the blood (full song)', LIB)?.song.id, '13', 'Nothing but the blood (full song) → the oldest of the two library rows')

console.log('\nexact title first')
eq(hit('HOSANNA (PRAISE IS RISING)', LIB), 'exact: Hosanna (Praise Is Rising)', 'a real title with brackets')
eq(hit('TO GOD BE THE GLORY', LIB), 'exact: To God be the glory', 'the plain song, although a bracketed one exists')
eq(hit('TO GOD BE THE GLORY (MY TRIBUTE)', LIB), 'exact: To God be the Glory (My Tribute)', 'the bracketed song, although a plain one exists')
eq(hit('10,000 REASONS', LIB), 'exact: 10000 Reasons', 'punctuation ignored')
eq(hit('MAJESTY (WORSHIP HIS MAJESTY)', LIB), 'exact: Majesty, Worship His Majesty', 'brackets against a comma')
eq(hit('Hosanna (Praise Is Rising)', lib('Hosanna', 'Hosanna (Praise Is Rising)')), 'exact: Hosanna (Praise Is Rising)', 'exact beats ignoring the bracket')

console.log('\nbracketed notes ignored')
eq(hit('WHO IS THIS KING (ONLY PRE CHORUS AND CHORUS)', LIB), 'bracket: Who is this King?', 'only pre chorus and chorus')
eq(hit('WHAT A BEAUTIFUL NAME (BRIDGE AND CHORUS ONLY)', LIB), 'bracket: What a beautiful name', 'bridge and chorus only')
eq(hit('PRAISE HIM (REJOICE)', LIB), 'bracket: Praise Him', 'a note the app has no word list for')
eq(hit('HOLY FOREVER (BRIDGE AND CHORUS', LIB), 'bracket: Holy Forever', 'bracket never closed')
eq(hit('HOLY FOREVER [CHORUS]', LIB), 'bracket: Holy Forever', 'square brackets')
eq(hit('TO GOD BE THE GLORY (CHORUS ONLY)', LIB), 'bracket: To God be the glory', 'the plain song fits better than the bracketed one')
eq(hit('HOSANNA (CHORUS ONLY)', LIB), 'bracket: Hosanna (Praise Is Rising)', 'bracket ignored on the library side too')
eq(hit('HOSANNA', lib('Hosanna (Praise Is Rising)', 'Hosanna (In The Highest)')), null, 'two songs fit equally: neither')
eq(hit('HALLELUJAH (YOUR LOVE IS AMAZING)', lib('Hallelujah (Saved By Your Mercy)')), null, 'two different real names in brackets')
eq(hit('(CHORUS ONLY)', LIB), null, 'nothing but a note')
eq(hit('HOW GREAT IS OUR GOD (BRIDGE ONLY)/HOW GREAT THOU ART (ONLY CHORUS)', lib('How great is our God', 'How great Thou art')), null, 'two songs on one row')

console.log('\nup to 2 wrong letters')
eq(hit('MIGHTY IS OUT GOD', LIB), 'typo: Mighty is Our God', '1 wrong letter')
eq(hit('I WILL EXALT YOU OH LORD', LIB), 'typo: I will exalt You O Lord', 'O and Oh')
eq(hit('WHAT A BEUTIFUL NAMES (CHORUS)', LIB), 'typo: What a beautiful name', '2 wrong letters and a bracket')
eq(hit('WHAT A BEUTIFL NAMES', LIB), null, '3 wrong letters is too many')
eq(hit('GLORIFY YOUR NAME', LIB), null, 'Thy and Your are different songs')
eq(hit('ALIVE', lib('Arise')), null, 'short titles never match by typo')
eq(hit('FOREVEN', LIB), null, '7 letters is too short')
eq(hit('HOLY LORD A', lib('Holy Lord B', 'Holy Lord C')), null, 'two songs fit equally: neither')
eq(hit('HIS NAME IS JESUS (THERE IS NO NO OTHER NAME)', LIB), 'typo: His name is Jesus (There is no other name)', 'typo inside a real bracketed name')
eq(hit('SHOUT TO THE LORD (IT BREAKS THE HEAVY YOKE)', LIB), 'typo: Shout To The Lord (Breaks the Heavy Yoke)', 'extra word inside a real bracketed name')

console.log('\nnever a typo')
eq(hit('PSALM 24 THE LORD', lib('Psalm 23 The Lord')), null, 'Psalm 23 and 24')
eq(hit('PSALM TWENTY FOUR', lib('Psalm Twenty Five')), null, 'numbers as words')
eq(hit('HE IS EXALTED 2', lib('He Is Exalted')), null, 'a number on one side only')
eq(hit('SHEPHERD (PSALM 24)', lib('Shepherd (Psalm 23)')), null, 'different numbers in brackets')
eq(hit('HOLY HOLY PART II', lib('Holy Holy Part III')), null, 'roman numerals')
eq(hit('YOU ARE SO GOD', lib('You Are So Good')), null, 'God and Good')
eq(hit('GOOD IS SO GOOD', lib('God is so good')), null, 'Good and God, other way round')
eq(hit('GOF IS SO GOOD', lib('God is so good')), 'typo: God is so good', 'a real typo in a God title still matches')

console.log('\nwhat the band sees')
eq(displayTitle('WHAT A BEAUTIFUL NAME (BRIDGE AND CHORUS ONLY)', 'What a beautiful name'), 'WHAT A BEAUTIFUL NAME', 'note left out')
eq(displayTitle('NOTHING BUT THE BLOOD (O PRECIOUS)', 'Nothing But The Blood'), 'NOTHING BUT THE BLOOD', 'linked: anything the library name lacks is a note')
eq(displayTitle('HOSANNA (PRAISE IS RISING)', 'Hosanna (Praise Is Rising)'), 'HOSANNA (PRAISE IS RISING)', 'real name kept')
eq(displayTitle('HOSANNA (PRAISE IS RISING) (CHORUS ONLY)', 'Hosanna (Praise Is Rising)'), 'HOSANNA (PRAISE IS RISING)', 'real name kept, note left out')
eq(displayTitle('SHOUT TO THE LORD (IT BREAKS THE HEAVY YOKE)', 'Shout To The Lord (Breaks the Heavy Yoke)'), 'SHOUT TO THE LORD (IT BREAKS THE HEAVY YOKE)', 'real name kept when spelt slightly differently')
eq(displayTitle('Hosanna (Praise is Rising)', 'Great and Mighty Is He'), 'Hosanna (Praise is Rising)', 'linked to a differently named song: name kept')
eq(displayTitle('LET YOUR GLORY FILL THIS HOUSE (ONLY CHORUS)', null), 'LET YOUR GLORY FILL THIS HOUSE', 'not in the library: playing note left out')
eq(displayTitle('SOMETHING NEW (ALIVE IN YOU)', null), 'SOMETHING NEW (ALIVE IN YOU)', 'not in the library: unknown bracket kept')
eq(displayTitle('HOW GREAT IS OUR GOD (BRIDGE ONLY)/HOW GREAT THOU ART (ONLY CHORUS)', null), 'HOW GREAT IS OUR GOD/HOW GREAT THOU ART', 'two songs on one row')
eq(displayTitle('(INTRO)', null), '(INTRO)', 'never an empty title')
eq(displayTitle('10,000 REASONS', '10000 Reasons'), '10,000 REASONS', 'no brackets, untouched')

console.log('\nold links after a corrected chart')
eq(linkClashes('PSALM 24', 'Psalm 23'), true, 'Psalm 23 chords must not stay on Psalm 24')
eq(linkClashes('YOU ARE GOD', 'You are Good'), true, 'nor Good on God')
eq(linkClashes('PSALM 23', 'The Lord Is My Shepherd'), false, 'a deliberate link to another title stays')
eq(linkClashes('O GIVE THANKS', 'The Lord Is Marching Out'), false, 'same, no numbers involved')
eq(linkClashes('PSALM 23 (CHORUS X2)', 'Psalm 23'), false, 'a number inside a note is no clash')
eq(linkClashes('YOU ARE SO GOOD', "You're So Good"), false, 'same song, spelt differently')

console.log('\n"add chords" suggestions')
eq(suggestSongs('Praise Him (Chorus)', LIB).match?.title, 'Praise Him', 'the match is offered')
eq(suggestSongs('Praise Him (Chorus)', LIB).suggestions[0].title, 'Praise Him', 'and comes first')
eq(suggestSongs('Good is God', lib('Good is God all the time')).match, null, 'a look-alike is offered, never picked')
eq(suggestSongs('Good is God', lib('Good is God all the time')).suggestions.length, 1, 'but still listed')

/** Just enough of supabase-js for the upload step, over plain arrays. */
type Row = Record<string, unknown>
function fakeDb(songs: Row[], library: Row[], links: Row[], failWrites = false) {
  const tables: Record<string, Row[]> = { songs, library_songs: library, song_links: links }
  const from = (name: string) => {
    let rows = [...tables[name]]
    let removing = false
    const q = {
      select: () => q,
      order: (col: string) => { rows.sort((a, b) => (a[col]! < b[col]! ? -1 : 1)); return q },
      eq: (col: string, v: unknown) => { rows = rows.filter(r => r[col] === v); return q },
      in: (col: string, vs: unknown[]) => { rows = rows.filter(r => vs.includes(r[col])); return q },
      delete: () => { removing = true; return q },
      upsert: async (add: Row[]) => {
        if (failWrites) return { error: { message: 'write refused' } }
        for (const a of add) if (!tables[name].some(r => r.song_id === a.song_id)) tables[name].push(a)
        return { error: null }
      },
      then: (done: (r: unknown) => void) => {
        if (removing) for (const r of rows) tables[name].splice(tables[name].indexOf(r), 1)
        done({ data: rows, error: null })
      },
    }
    return q
  }
  return { client: { from } as unknown as Parameters<typeof linkServiceSongs>[0], links }
}

async function uploadChecks() {
  console.log('\nchart upload')
  const song = (id: string, title: string, in_chart = true) => ({ id, title, in_chart, service_id: 'svc', order_index: Number(id) })
  const libRow = (id: string, title: string, created_at: string) => ({ id, title, created_at })
  const songs = [
    song('1', 'O PRAISE THE NAME (CHORUS ONLY)'), song('2', 'NOTHING BUT THE BLOOD (FULL SONG)'), song('3', 'WASHED'),
    song('4', 'PSALM 24'), song('5', 'PRAISE HIM (CHORUS)'), song('6', 'TREMBLE (BRIDGE)', false),
  ]
  const library = [
    libRow('new', 'Nothing but the Blood', '2026-08-12'), libRow('old', 'Nothing But The Blood', '2026-08-02'),
    libRow('opn', 'O Praise the Name', '2026-07-01'), libRow('w', 'Washed', '2026-07-02'), libRow('p23', 'Psalm 23', '2026-07-03'),
    libRow('ph', 'Praise Him', '2026-07-04'), libRow('other', 'Rejoice', '2026-07-05'), libRow('t', 'Tremble', '2026-07-06'),
  ]
  const db = fakeDb(songs, library, [{ song_id: '4', library_song_id: 'p23' }, { song_id: '5', library_song_id: 'other' }])
  const linkOf = (id: string) => db.links.find(l => l.song_id === id)?.library_song_id ?? null

  await dropClashingLinks(db.client, 'svc')
  eq(linkOf('4'), null, 'Psalm 23 link removed from Psalm 24')
  eq(linkOf('5'), 'other', 'a link someone chose is kept')

  const made = await linkServiceSongs(db.client, 'svc')
  eq(linkOf('1'), 'opn', 'O Praise the Name linked')
  eq(linkOf('2'), 'old', 'Nothing But The Blood linked to the oldest row')
  eq(linkOf('5'), 'other', 'existing link not replaced')
  eq(linkOf('6'), null, 'a song no longer on the chart is left alone')
  eq(made.map(m => `${m.chart} > ${m.library}`).join(' | '),
    'O PRAISE THE NAME (CHORUS ONLY) > O Praise the Name | NOTHING BUT THE BLOOD (FULL SONG) > Nothing But The Blood', 'the message lists each match made')
  eq((await linkServiceSongs(db.client, 'svc')).length, 0, 'uploading again makes nothing twice')

  const broken = fakeDb(songs, library, [], true)
  eq(await linkServiceSongs(broken.client, 'svc').then(() => 'silent', (e: Error) => e.message), 'write refused', 'a failed save is reported')
}

uploadChecks().then(() => {
  console.log(failures === 0 ? `\nAll ${count} match checks passed.` : `\n${failures} of ${count} match checks FAILED.`)
  process.exit(failures === 0 ? 0 : 1)
}).catch(err => { console.error('Crashed:', err); process.exit(1) })
