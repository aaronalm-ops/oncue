/**
 * Song title matching: which library song does this chart title mean?
 * Pure and shared, so chart upload, "add chords" and setlist attach always
 * agree. Rules run in order and the first one that finds a song wins:
 *
 *   exact    same title, ignoring case and punctuation
 *   bracket  "O Praise the Name (Chorus only)" → "O Praise the Name"
 *   typo     up to 2 wrong letters, on titles of 8 or more letters
 *
 * Two different songs fitting equally well means no match: a missing link is
 * one tap to fix, wrong chords on stage are not.
 */

/** Same normalisation as the library's norm_title column (v17). */
export const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()

const MAX_TYPOS = 2
const MIN_TYPO_LETTERS = 8

/** "(…)" or "[…]"; a bracket the conductor forgot to close runs to the end. */
const BRACKETS = /[([][^()[\]]*(?:[)\]]|$)/g

export const stripBrackets = (t: string) => t.replace(BRACKETS, ' ').replace(/\s+/g, ' ').trim()
const bracketGroups = (t: string) => (t.match(BRACKETS) ?? []).map(normTitle).filter(Boolean)

/** Words that describe HOW a song is played, never what it is called. */
const NOTE_WORDS = new Set((
  'only just full whole entire half part parts first second third last final both song x and then to the of for from with in no ' +
  'chorus choruses verse verses bridge bridges prechorus pre intro outro interlude instrumental ending end start tag refrain vamp ' +
  'medley reprise repeat times time twice once slow fast slowly acoustic version ver transition key scale transpose'
).split(' '))

/** "(ONLY PRE CHORUS AND CHORUS)", "(full song)", "(x2)", "(V1 & CHORUS)". */
const isNote = (group: string) =>
  group.split(' ').every(w => NOTE_WORDS.has(w) || /^(?:x|v|c|b)?\d+x?$/.test(w))

const NUMBER_WORDS = new Set((
  'one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty seventy eighty ninety hundred thousand ' +
  'first second third fourth fifth ii iii iv vi vii viii'
).split(' '))
const numbersIn = (norm: string) =>
  norm.split(' ').flatMap(w => (NUMBER_WORDS.has(w) ? [w] : w.match(/\d+/g) ?? [])).join(' ')
const countWord = (norm: string, word: string) => norm.split(' ').filter(w => w === word).length

/** One letter apart on paper, different songs in the room: Psalm 23 and 24,
 *  "You are God" and "You are Good". Takes normalised titles. */
function differentSongs(a: string, b: string): boolean {
  if (numbersIn(a) !== numbersIn(b)) return true
  return countWord(a, 'god') !== countWord(b, 'god') && countWord(a, 'good') !== countWord(b, 'good')
}

/** Wrong, missing or extra letters between two normalised titles. Spaces are
 *  ignored: "Waymaker" and "Way Maker" have no wrong letters. */
function lettersOff(a: string, b: string): number {
  const x = a.replace(/ /g, ''), y = b.replace(/ /g, '')
  let row = Array.from({ length: y.length + 1 }, (_, j) => j)
  for (let i = 1; i <= x.length; i++) {
    const next = [i]
    for (let j = 1; j <= y.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[y.length]
}

/** Typo distance, or null when these can't be the same title misspelt. */
function typoDistance(a: string, b: string): number | null {
  const lettersIn = (s: string) => s.replace(/[^a-z]/g, '').length
  if (Math.min(lettersIn(a), lettersIn(b)) < MIN_TYPO_LETTERS || differentSongs(a, b)) return null
  const d = lettersOff(a, b)
  return d <= MAX_TYPOS ? d : null
}

export interface TitledSong { id: string; title: string }
export type MatchRule = 'exact' | 'bracket' | 'typo'
export type TitleMatch<T> = { song: T; rule: MatchRule }

/**
 * @param library OLDEST FIRST. When the library holds one title twice, the
 *   oldest row stands for it, as everywhere else in the app.
 */
export function matchTitle<T extends TitledSong>(chartTitle: string, library: readonly T[]): TitleMatch<T> | null {
  const full = normTitle(chartTitle)
  if (!full) return null

  const songs: Array<{ song: T; full: string; bare: string; groups: string[] }> = []
  const seen = new Set<string>()
  for (const song of library) {
    const f = normTitle(song.title)
    if (!f || seen.has(f)) continue
    seen.add(f)
    songs.push({ song, full: f, bare: normTitle(stripBrackets(song.title)), groups: bracketGroups(song.title) })
  }

  const exact = songs.find(s => s.full === full)
  if (exact) return { song: exact.song, rule: 'exact' }

  /** The single closest song; 'tie' when two are equally close. */
  const closest = (pool: typeof songs, distance: (s: (typeof songs)[number]) => number | null) => {
    let best: { song: T; d: number } | null = null
    let tied = false
    for (const s of pool) {
      const d = distance(s)
      if (d === null || (best && d > best.d)) continue
      tied = best !== null && d === best.d
      best = { song: s.song, d }
    }
    return tied ? 'tie' as const : best
  }

  const groups = bracketGroups(chartTitle)
  const nameGroups = groups.filter(g => !isNote(g))

  // A bracket that is part of the name can carry the typo itself. Settle that
  // before ignoring brackets, or "Shout to the Lord (It Breaks the Heavy Yoke)"
  // lands on plain "Shout to the Lord" while its own song sits in the library.
  if (nameGroups.length > 0) {
    const named = closest(songs.filter(s => s.groups.length > 0), s => typoDistance(full, s.full))
    if (named === 'tie') return null
    if (named) return { song: named.song, rule: 'typo' }
  }

  const bare = normTitle(stripBrackets(chartTitle))
  if (!bare) return null

  // "Hallelujah (Your Love Is Amazing)" and "Hallelujah (Saved By Your Mercy)"
  // share everything except the part that tells them apart.
  const pool = songs.filter(s => s.bare && !(nameGroups.length > 0 && s.groups.some(g => !isNote(g))))

  // A library title without brackets is a closer fit than one with.
  const ignoring = closest(pool, s => (s.full === bare ? 0 : s.bare === bare ? 1 : null))
  if (ignoring === 'tie') return null
  if (ignoring) return { song: ignoring.song, rule: 'bracket' }

  const typo = closest(pool, s => {
    const d = typoDistance(bare, s.bare)
    return d === null ? null : d * 2 + (s.groups.length > 0 ? 1 : 0)
  })
  return typo && typo !== 'tie' ? { song: typo.song, rule: 'typo' } : null
}

/**
 * Is an existing link pointing at a look-alike (Psalm 23's chords on Psalm
 * 24)? A corrected chart re-uses the old song row, link included, when titles
 * are close, so upload re-checks. Links between plainly different titles are
 * someone's deliberate choice and never count as clashing.
 */
export function linkClashes(chartTitle: string, linkedTitle: string): boolean {
  const pairs = [
    [normTitle(chartTitle), normTitle(linkedTitle)],
    [normTitle(stripBrackets(chartTitle)), normTitle(stripBrackets(linkedTitle))],
  ]
  if (pairs.some(([a, b]) => a === b)) return false
  const [a, b] = pairs[1]
  return !!a && !!b && differentSongs(a, b) && lettersOff(a, b) <= 3
}

/**
 * The title the band sees. The stored title keeps the conductor's note; this
 * leaves it out: "What a Beautiful Name (Bridge and Chorus Only)" shows as
 * "What a Beautiful Name". Brackets in the library song's own name stay, and
 * without a library song to compare with only plain playing notes go.
 */
export function displayTitle(chartTitle: string, libraryTitle?: string | null): string {
  let sameSong = false
  let own: string[] = []
  if (libraryTitle) {
    if (normTitle(libraryTitle) === normTitle(chartTitle)) return chartTitle
    const a = normTitle(stripBrackets(chartTitle)), b = normTitle(stripBrackets(libraryTitle))
    sameSong = a === b || typoDistance(a, b) !== null
    if (sameSong) own = bracketGroups(libraryTitle)
  }
  const shown = chartTitle
    .replace(BRACKETS, raw => {
      const g = normTitle(raw)
      const keep = isNote(g) ? own.includes(g) : !sameSong || own.some(o => lettersOff(o, g) <= MAX_TYPOS)
      return keep ? raw : ' '
    })
    .replace(/\s+/g, ' ').replace(/ \//g, '/').trim()
  return normTitle(shown) ? shown : chartTitle
}

/** For "Adds to" lists: the confident match first, then looser look-alikes
 *  (one title inside the other) for a person to choose from. */
export function suggestSongs<T extends TitledSong>(title: string, library: readonly T[]): { match: T | null; suggestions: T[] } {
  const target = normTitle(title)
  if (!target) return { match: null, suggestions: [] }
  const match = matchTitle(title, library)?.song ?? null
  const loose = library.filter(s => {
    const n = normTitle(s.title)
    return s !== match && (n.includes(target) || target.includes(n)) && Math.min(n.length, target.length) >= 5
  })
  return { match, suggestions: (match ? [match, ...loose] : loose).slice(0, 5) }
}
