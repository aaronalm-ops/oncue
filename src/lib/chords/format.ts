/**
 * OnCue internal chord text format ("body"). Human-editable, line-based:
 *
 *   # Verse 1              → section header
 *   > Chorus x2            → flow marker (jump to an earlier section)
 *   [G]Praise [C]Him       → lyric line with inline chords
 *   [G] [C] [D]            → instrumental line (chords only)
 *   plain text             → lyric line without chords
 *   (To Verse)  [ to end]  → annotations survive verbatim inside lines
 *
 * Stored in song_versions.content_chordpro. Sections are derived from this
 * text on demand (approval validity check + viewer) — never persisted.
 */

export interface ChordToken {
  chord: string | null // null = plain text run
  text: string
}

export type BodyLine =
  | { type: 'section'; label: string }
  | { type: 'flow'; label: string; times: number }
  | { type: 'line'; parts: ChordToken[]; instrumental: boolean }
  | { type: 'blank' }

export interface DerivedSection {
  order_index: number
  label: string
  content: string
}

// Chord grammar: root + quality/extensions + optional slash bass.
// Deliberately loose on extensions (Em9, F#m7, Esus, A2/7, E7(#9), Bm7, D2)
// so real-world sheets pass through; validity is the reviewer's call.
export const CHORD_RE =
  /^[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add|M)?[0-9]*(?:\((?:[^)]{1,6})\))?(?:(?:\/|\\)[A-G0-9](?:#|b)?[0-9]*)*$/

const ANNOTATION_TOKEN_RE = /^(?:x\d{1,2}|\d{1,2}x|\(\d{1,2}\s*times?\)|\(repeat\)|N\.?C\.?)$/i

export function isChordToken(tok: string): boolean {
  const t = tok.replace(/^[([]+|[)\]]+$/g, '') // tolerate wrapping brackets
  if (!t) return false
  return CHORD_RE.test(t) || ANNOTATION_TOKEN_RE.test(tok)
}

/** ≥70% chordish tokens, nothing word-like, sane length → chord line */
export function isChordLine(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0 || tokens.length > 24) return false
  let chordish = 0
  for (const tok of tokens) {
    if (isChordToken(tok)) chordish++
    else if (/^[a-z]{3,}$/.test(tok)) return false // lowercase word = lyrics
  }
  return chordish / tokens.length >= 0.7
}

export function parseBody(body: string): BodyLine[] {
  const out: BodyLine[] = []
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) {
      out.push({ type: 'blank' })
      continue
    }
    if (trimmed.startsWith('# ')) {
      out.push({ type: 'section', label: trimmed.slice(2).trim() })
      continue
    }
    if (trimmed.startsWith('> ')) {
      const m = trimmed.slice(2).trim().match(/^(.*?)(?:\s*[x×]\s*(\d{1,2})|\s*(\d{1,2})\s*[x×])?$/i)
      out.push({
        type: 'flow',
        label: (m?.[1] ?? trimmed.slice(2)).trim(),
        times: parseInt(m?.[2] ?? m?.[3] ?? '1', 10) || 1,
      })
      continue
    }
    const parts = parseInlineChords(line)
    // Instrumental = chords with NO lyric text at all. Never classify by
    // "every word has a chord" — "[G]Hallelujah [D]hallelujah" is a lyric
    // line, and treating it as instrumental silently dropped the lyrics.
    const instrumental = parts.some(p => p.chord !== null)
      && parts.every(p => p.text.trim() === '')
    out.push({ type: 'line', parts, instrumental })
  }
  // drop trailing blanks
  while (out.length && out[out.length - 1].type === 'blank') out.pop()
  return out
}

export function parseInlineChords(line: string): ChordToken[] {
  const parts: ChordToken[] = []
  const re = /\[([^\]\n]{1,24})\]/g
  let last = 0
  let m: RegExpExecArray | null
  let pending: string | null = null
  while ((m = re.exec(line)) !== null) {
    const before = line.slice(last, m.index)
    if (pending !== null || before) parts.push({ chord: pending, text: before })
    pending = m[1]
    last = re.lastIndex
  }
  const tail = line.slice(last)
  if (pending !== null || tail) parts.push({ chord: pending, text: tail })
  if (parts.length === 0) parts.push({ chord: null, text: line })
  return parts
}

/** Derive sections from body text. Content before any header gets an implicit "Song" section. */
export function deriveSections(body: string): DerivedSection[] {
  const sections: DerivedSection[] = []
  let currentLabel: string | null = null
  let buf: string[] = []

  function flush() {
    const content = buf.join('\n').replace(/^\n+|\n+$/g, '')
    if (currentLabel !== null || content) {
      sections.push({
        order_index: sections.length,
        label: currentLabel ?? 'Song',
        content,
      })
    }
    buf = []
  }

  for (const raw of body.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('# ')) {
      flush()
      currentLabel = trimmed.slice(2).trim()
    } else {
      buf.push(raw)
    }
  }
  flush()
  return sections.filter(s => s.label !== 'Song' || s.content !== '')
}

/** Normalise a section label for fuzzy matching: "CHORUS 2 (HE HAS DONE…)" → "chorus" */
export function normalizeSectionLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z]/g, ' ')
    .trim()
    .split(/\s+/)[0] ?? ''
}

/** Full normalised label including number: "Verse 2" → "verse 2" */
/**
 * Does this CHART label mean "play the whole song" rather than one section?
 *
 * Charts written for rehearsal often say FULL SONG instead of listing
 * sections, and no chord sheet will ever have a section by that name — so it
 * matched nothing and the pane offered a "map to a sheet section…" dropdown
 * for something that isn't a section.
 *
 * Deliberately narrow. "FULL BAND" is a real chart label meaning everyone
 * plays, NOT the whole song, so anything following full/whole/entire/complete
 * has to be song/chart/sheet — or absent entirely.
 */
export function isWholeSongLabel(label: string): boolean {
  const full = normalizeSectionLabelFull(label)
  return /^(full|whole|entire|complete)$/.test(full)
    || /^(full|whole|entire|complete)\s+(song|chart|sheet)\b/.test(full)
    || /^song$/.test(full)
}

/**
 * Is this chart row only a key change ("TRANSPOSE", "KEY CHANGE")? Nobody sings
 * it, so no chord sheet has a section for it and it needs no mapping. Accepts
 * leftovers like "Transpose +2" for charts saved before the parser read them.
 */
export function isKeyChangeLabel(label: string): boolean {
  return /^(transpose|key change)( (to|up|down|of|key|[a-g][b]?m?|\d{1,2}))*$/.test(normalizeSectionLabelFull(label))
}

export function normalizeSectionLabelFull(label: string): string {
  return label
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// ============================================================
// Transposition — deterministic music theory, no guessing.
// Unknown tokens pass through untouched (the viewer flags them).
// ============================================================

const SHARP_SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_SCALE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const NOTE_INDEX: Record<string, number> = {
  'C': 0, 'B#': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'Fb': 4,
  'F': 5, 'E#': 5, 'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9,
  'A#': 10, 'Bb': 10, 'B': 11, 'Cb': 11,
}
// Keys whose signatures spell flats (majors + common minors)
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm'])

export const ALL_KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

export function keyIndex(key: string): number | null {
  const m = key.trim().match(/^([A-G](?:#|b)?)(m)?$/)
  if (!m) return null
  return NOTE_INDEX[m[1]] ?? null
}

/** Transpose one chord symbol by `semitones`, spelling for `targetKey`. */
export function transposeChord(chord: string, semitones: number, targetKey: string): string {
  if (semitones % 12 === 0) return chord
  const useFlats = FLAT_KEYS.has(targetKey.trim())
  const scale = useFlats ? FLAT_SCALE : SHARP_SCALE

  // Transpose every note-root occurrence: leading root and any post-slash roots.
  return chord.replace(/(^|\/)([A-G](?:#|b)?)/g, (full, prefix: string, note: string) => {
    const idx = NOTE_INDEX[note]
    if (idx === undefined) return full
    return prefix + scale[((idx + semitones) % 12 + 12) % 12]
  })
}

/** Transpose all [chords] in a body text. Non-chord text is untouched. */
export function transposeBody(body: string, fromKey: string, toKey: string): string {
  const from = keyIndex(fromKey)
  const to = keyIndex(toKey)
  if (from === null || to === null) return body
  const semitones = ((to - from) % 12 + 12) % 12
  if (semitones === 0) return body
  return body.replace(/\[([^\]\n]{1,24})\]/g, (full, chord: string) => {
    // Only transpose real chords — bracketed annotations like [Build],
    // [Instrumental], [Interlude] must survive verbatim (else B→C# = "Cuild").
    return isChordToken(chord) ? `[${transposeChord(chord, semitones, toKey)}]` : full
  })
}

// ============================================================
// Mid-song key changes (modulation). The chart may mark a section with a
// key-change (e.g. "LAST CHORUS (KEY A)"). A change persists from that
// section to the end of the song unless another marker appears.
// ============================================================

/** Signed semitone distance fromKey → toKey (0..11), or null if unparseable. */
export function semitonesBetween(fromKey: string | null | undefined, toKey: string | null | undefined): number | null {
  if (!fromKey || !toKey) return null
  const a = keyIndex(fromKey)
  const b = keyIndex(toKey)
  if (a === null || b === null) return null
  return ((b - a) % 12 + 12) % 12
}

/** Key `semitones` above `key`, spelled like the transpose UI (ALL_KEYS). */
export function keyAtOffset(key: string, semitones: number): string {
  const idx = keyIndex(key)
  if (idx === null) return key
  const minor = /m$/.test(key.trim()) ? 'm' : ''
  return ALL_KEYS[((idx + semitones) % 12 + 12) % 12] + minor
}

/**
 * Resolve each chart section's SOUNDING key from the song's base key and the
 * sparse per-section markers (null = no marker on that section). A marker
 * carries forward until the next one. Returns one key per section (null when
 * no base key is known and no marker has appeared yet).
 */
export function effectiveSectionKeys(
  baseKey: string | null,
  keyChanges: (string | null)[],
): (string | null)[] {
  let current = baseKey && keyIndex(baseKey) !== null ? baseKey : null
  return keyChanges.map(kc => {
    if (kc && keyIndex(kc) !== null) current = kc
    return current
  })
}

// ============================================================
// Instrument-aware transpose hint. The band always sounds in the chart key
// (`actualKey`); the chords on screen are shown in `targetKey` (the player's
// preferred/fingering key). This tells each instrument how to bridge the two:
//   guitar   → a capo position   (play targetKey shapes, capo up to actualKey)
//   keyboard → a transpose number (play targetKey, dial the keyboard to sound
//              in actualKey — e.g. actual E, target F → -1)
//   anything else → no hint (they read the actual key)
// ============================================================

export type TransposeMode = 'capo' | 'keyboard' | 'none'

export function instrumentTransposeMode(instrument: string | null | undefined): TransposeMode {
  const i = (instrument ?? '').toLowerCase()
  if (/key|piano|synth|organ/.test(i)) return 'keyboard'
  if (/guitar|ukulele|capo/.test(i) && !/bass/.test(i)) return 'capo'
  return 'none'
}

export interface TransposeHint {
  mode: 'capo' | 'keyboard'
  value: number // capo: 0..11 frets; keyboard: -5..+6 semitones
  label: string // e.g. "Capo 4", "Transpose -1", "No capo"
}

/** How this instrument bridges the sounding key to the shown key, or null. */
export function transposeHint(
  actualKey: string | null | undefined,
  targetKey: string | null | undefined,
  instrument: string | null | undefined,
): TransposeHint | null {
  const mode = instrumentTransposeMode(instrument)
  if (mode === 'none' || !actualKey || !targetKey) return null
  const a = keyIndex(actualKey)
  const t = keyIndex(targetKey)
  if (a === null || t === null) return null
  const raw = ((a - t) % 12 + 12) % 12 // semitones the shown key sits below actual
  if (mode === 'capo') {
    return { mode, value: raw, label: raw === 0 ? 'No capo' : `Capo ${raw}` }
  }
  let n = raw
  if (n > 6) n -= 12 // nearest signed dial, -5..+6
  return { mode, value: n, label: n === 0 ? 'No transpose' : `Transpose ${n > 0 ? '+' : ''}${n}` }
}

// ============================================================
// Chart-flow reorder: rearrange a chord body's sections to follow
// the conductor's chart (Intro → Verse → Chorus → …).
// ============================================================

export interface ReorderResult {
  body: string
  matched: number
  unmatched: string[] // chart labels with no chord section
}

/**
 * Rebuild the body in the order of `chartLabels` (the service chart's section
 * labels, in order). Matching: exact full label first ("verse 2"), then base
 * word ("verse"). A chord section may be reused when the chart repeats it.
 * Chart labels with no match are skipped (reported), and chord sections never
 * matched are appended at the end under their own headers so nothing is lost.
 *
 * `opts.keyChanges` (index-aligned with chartLabels, sparse) applies mid-song
 * modulations: the affected sections are transposed by the modulation interval
 * and their headers gain a "· KEY UP n" cue. The cue is RELATIVE on purpose —
 * it stays true even after the viewer transposes the whole sheet to their own
 * key (a uniform shift preserves the interval).
 */
export function reorderBodyToChart(
  body: string,
  chartLabels: string[],
  opts?: { keyChanges?: (string | null)[]; storedKey?: string | null; songKey?: string | null },
): ReorderResult {
  const sections = deriveSections(body)
  if (sections.length === 0) return { body, matched: 0, unmatched: [] }

  // Per-chart-index modulation deltas (semitones above the song's base key)
  const kcBase = opts?.songKey ?? opts?.storedKey ?? null
  const effKeys = opts?.keyChanges && kcBase && keyIndex(kcBase) !== null
    ? effectiveSectionKeys(kcBase, opts.keyChanges)
    : null
  const canShift = opts?.storedKey != null && keyIndex(opts.storedKey) !== null

  const byFull = new Map<string, DerivedSection[]>()
  const byBase = new Map<string, DerivedSection[]>()
  for (const s of sections) {
    const full = normalizeSectionLabelFull(s.label)
    const base = normalizeSectionLabel(s.label)
    byFull.set(full, [...(byFull.get(full) ?? []), s])
    byBase.set(base, [...(byBase.get(base) ?? []), s])
  }

  const out: string[] = []
  const used = new Set<number>()
  const unmatched: string[] = []
  let matched = 0
  // Per-label cursor so "VERSE, VERSE" walks Verse 1 → Verse 2, then wraps.
  const cursors = new Map<string, number>()

  for (let ci = 0; ci < chartLabels.length; ci++) {
    const chartLabel = chartLabels[ci]
    const full = normalizeSectionLabelFull(chartLabel)
    const base = normalizeSectionLabel(chartLabel)
    const pool = byFull.get(full)?.length ? byFull.get(full)! : (byBase.get(base) ?? [])

    // Modulation delta for this chart position (0 = still in the base key)
    const delta = effKeys ? (semitonesBetween(kcBase, effKeys[ci] ?? kcBase) ?? 0) : 0
    const shifting = delta !== 0 && canShift
    const signed = delta > 6 ? delta - 12 : delta
    const keyCue = shifting ? ` · KEY ${signed > 0 ? 'UP' : 'DOWN'} ${Math.abs(signed)}` : ''

    if (pool.length === 0) {
      // Same whole-song handling as the pane: emit the chart's own wording as
      // a group header, then the entire sheet under it.
      if (isWholeSongLabel(chartLabel) && sections.length > 0) {
        out.push(`# ${chartLabel}${keyCue}`)
        for (const s of sections) {
          out.push(`# ${s.label}`)
          if (s.content) out.push(s.content)
          used.add(s.order_index)
        }
        out.push('')
        matched++
        continue
      }
      // A key change row has no chords of its own: keep it as a step, with its cue
      if (isKeyChangeLabel(chartLabel)) {
        out.push(`# ${chartLabel}${keyCue}`, '')
        continue
      }
      unmatched.push(chartLabel)
      continue
    }
    const cursorKey = pool === byFull.get(full) ? `f:${full}` : `b:${base}`
    const cursor = cursors.get(cursorKey) ?? 0
    const section = pool[cursor % pool.length]
    cursors.set(cursorKey, cursor + 1)
    used.add(section.order_index)
    matched++
    // Keep the CHART's label (the conductor's wording) as the header
    out.push(`# ${chartLabel}${keyCue}`)
    if (section.content) {
      out.push(shifting
        ? transposeBody(section.content, opts!.storedKey!, keyAtOffset(opts!.storedKey!, delta))
        : section.content)
    }
    out.push('')
  }

  // Anything never used goes at the end, unchanged
  const leftovers = sections.filter(s => !used.has(s.order_index))
  if (leftovers.length > 0 && matched > 0) {
    for (const s of leftovers) {
      out.push(`# ${s.label}`)
      if (s.content) out.push(s.content)
      out.push('')
    }
  }

  if (matched === 0) return { body, matched: 0, unmatched }
  return { body: out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/g, ''), matched, unmatched }
}

// ============================================================
// Per-chart-section mapping for the combined chart+chords pane:
// one entry per chart section, in chart order, so the pane can
// highlight and follow the live position (index-aligned).
// ============================================================

export interface ChartSectionChords {
  label: string // the chart's label (conductor's wording)
  content: string | null // matched chord content, or null
  /** true when the chart said FULL SONG and this carries the entire sheet */
  wholeSong?: boolean
}

export interface ChartChordsMap {
  sections: ChartSectionChords[]
  leftovers: DerivedSection[] // chord sections the chart never used
  matched: number
}

/**
 * `overrides`: manual chart→chord section maps (chart label normalized-full →
 * chord section label), set by editors when auto-matching can't work
 * (e.g. chart "INSTRUMENTAL SOLO" → sheet "Interlude"). Highest precedence.
 */
export function mapChartSectionsToChords(
  body: string,
  chartLabels: string[],
  overrides?: Record<string, string>,
): ChartChordsMap {
  const chordSections = deriveSections(body)

  // A song the chart hasn't sectioned at all — a fresh setlist entry nobody
  // has played before, or an impromptu — has nothing to map against. Show the
  // whole sheet as ONE in-chart card. Falling through would put every section
  // under "not in this week's chart", dimmed, which is exactly backwards: it
  // IS this week's chart, it just has no structure yet.
  if (chartLabels.length === 0 && chordSections.length > 0) {
    return {
      sections: [{ label: 'Whole song', content: body.trim() || null, wholeSong: true }],
      leftovers: [],
      matched: 1,
    }
  }

  const byFull = new Map<string, DerivedSection[]>()
  const byBase = new Map<string, DerivedSection[]>()
  for (const s of chordSections) {
    const full = normalizeSectionLabelFull(s.label)
    const base = normalizeSectionLabel(s.label)
    byFull.set(full, [...(byFull.get(full) ?? []), s])
    byBase.set(base, [...(byBase.get(base) ?? []), s])
  }

  const used = new Set<number>()
  const cursors = new Map<string, number>()
  let matched = 0

  const sections: ChartSectionChords[] = chartLabels.map(chartLabel => {
    const full = normalizeSectionLabelFull(chartLabel)
    const base = normalizeSectionLabel(chartLabel)

    // Manual override first
    const mappedLabel = overrides?.[full]
    let pool: DerivedSection[] = []
    if (mappedLabel !== undefined) {
      pool = byFull.get(normalizeSectionLabelFull(mappedLabel)) ?? []
    }
    if (pool.length === 0) {
      pool = byFull.get(full)?.length ? byFull.get(full)! : (byBase.get(base) ?? [])
    }
    if (pool.length === 0) {
      // "FULL SONG" and friends: hand over the entire sheet, and consume every
      // section so the same content doesn't ALSO appear under "not in this
      // week's chart". Checked after the label match on purpose — a sheet that
      // genuinely has a section called "Full Song" should win.
      if (isWholeSongLabel(chartLabel) && chordSections.length > 0) {
        for (const cs of chordSections) used.add(cs.order_index)
        matched++
        return { label: chartLabel, content: body.trim() || null, wholeSong: true }
      }
      return { label: chartLabel, content: null }
    }

    const cursorKey = `p:${normalizeSectionLabelFull(pool[0].label)}`
    const cursor = cursors.get(cursorKey) ?? 0
    const section = pool[cursor % pool.length]
    cursors.set(cursorKey, cursor + 1)
    used.add(section.order_index)
    matched++
    return { label: chartLabel, content: section.content || null }
  })

  return {
    sections,
    leftovers: chordSections.filter(s => !used.has(s.order_index)),
    matched,
  }
}
