import ExcelJS from 'exceljs'
import { keyAtOffset, keyIndex } from './chords/format'

const INTRO_ORANGE = 'FFFF9900'
// Filename formats: "THURSDAY 28-05-2026 CHART.xlsx" or "THURSDAY_28-05-2026_CHART.xlsx"
const FILENAME_RE = /^(THURSDAY|SATURDAY)[_ ](\d{2}-\d{2}-\d{4})[_ ]CHART\.xlsx$/i

export interface ParsedInstruction {
  instrument: string
  text: string
  is_intro: boolean
}

export interface ParsedSection {
  order_index: number
  label: string
  comments: string
  key_change: string | null // mid-song modulation: sounding key FROM this section on
  instructions: ParsedInstruction[]
}

export interface ParsedSong {
  order_index: number
  title: string
  scale: string | null
  medley_group: string | null
  reference_links: string[]
  sections: ParsedSection[]
}

export interface ParseResult {
  day_of_week: 'THURSDAY' | 'SATURDAY'
  service_date: string // YYYY-MM-DD
  source_filename: string
  instruments: string[]
  songs: ParsedSong[]
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim()
  // Rich text object: { richText: [{ text: string }] }
  if (typeof value === 'object' && 'richText' in (value as object)) {
    const rt = (value as { richText: { text: string }[] }).richText
    return rt.map(r => r.text).join('').trim()
  }
  // Hyperlink object: { text: string, hyperlink: string }
  if (typeof value === 'object' && 'text' in (value as object)) {
    return String((value as { text: string }).text).trim()
  }
  // Formula result
  if (typeof value === 'object' && 'result' in (value as object)) {
    return cellText((value as { result: ExcelJS.CellValue }).result)
  }
  return ''
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>]+/g) ?? []
  return matches.filter(u => u.includes('youtube') || u.includes('youtu.be'))
}

// ============================================================
// Mid-song key change ("transpose mid song"). The conductor marks it on the
// section row where the modulation happens, in the STRUCTURE cell (preferred)
// or the COMMENTS cell:
//
//   LAST CHORUS (KEY A)      absolute — the word KEY + the new key
//   CHORUS - KEY OF Bb       KEY OF / KEY TO / NEW KEY / KEY CHANGE all work
//   BRIDGE (UP 2)            relative — must be wrapped in ( ) or [ ]
//   CHORUS (+1)              +n / -n, wrapped
//   KEY CHANGE A             a marker on its own row becomes a visible
//                            "KEY CHANGE" step in the flow
//   TRANSPOSE +2             also -1, UP 2, DOWN 1, 2, TO A, A, or +1 TRANSPOSE;
//                            on its own row it stays as a "TRANSPOSE" step
//   TRANSPOSE                with the amount in COMMENTS ("+1 Transpose", "+1", "A")
//
// The change applies from that section to the end of the song, unless a later
// marker changes it again (e.g. back to the original key). Relative markers
// count from the key in force at that point, so they add up through the song;
// with no known key they're ignored.
// The marker is stripped from the label (so chord-sheet matching stays clean)
// but left verbatim in comments (humans read those).
//
// Comments are often one cell merged over several sections, describing the plan
// in prose. A merged comment, or any comment that says TRANSPOSE, only counts
// when it is nothing but the marker.
// ============================================================

/** "A", "BB", "f#", "Abm" → canonical "A" / "Bb" / "F#" / "Abm", or null. */
function normalizeKeyToken(raw: string): string | null {
  const m = raw.trim().match(/^([A-Ga-g])([#♯]|[bB♭])?([mM])?$/)
  if (!m) return null
  const key = m[1].toUpperCase()
    + (m[2] ? (m[2] === '#' || m[2] === '♯' ? '#' : 'b') : '')
    + (m[3] ? 'm' : '')
  return keyIndex(key) !== null ? key : null
}

// Absolute: requires the word KEY, so prose like "(ALL)" or "TO A" never triggers.
const KC_ABS_RE =
  /(?:NEW\s+)?KEY(?:\s*CHANGE)?(?:\s+(?:OF|TO))?\s*[:\-–]?\s*([A-G][#♯bB♭]?[mM]?)(?![A-Za-z0-9#♯])/i
// Relative: only when wrapped — "(UP 2)", "[+1]" — or right after the word KEY.
const KC_REL_WRAPPED_RE = /[(\[]\s*(?:(UP|DOWN)\s+(\d{1,2})|([+-])\s*(\d{1,2}))\s*[)\]]/i
const KC_REL_AFTER_KEY_RE = /KEY(?:\s*CHANGE)?\s*[:\-–]?\s*(?:(UP|DOWN)\s+(\d{1,2})|([+-])\s*(\d{1,2}))(?!\d)/i
// Strip forms (label only): the marker plus any wrapping brackets / dangling dash.
const KC_STRIP_RE = new RegExp(
  '\\s*[-–]?\\s*[(\\[]?\\s*(?:' +
  '(?:NEW\\s+)?KEY(?:\\s*CHANGE)?(?:\\s+(?:OF|TO))?\\s*[:\\-–]?\\s*[A-G][#♯bB♭]?[mM]?(?![A-Za-z0-9#♯])' +
  '|KEY\\s*CHANGE\\s*[:\\-–]?\\s*[(\\[]?\\s*(?:(?:UP|DOWN)\\s+|[+-]\\s*)\\d{1,2}(?:\\s+TO\\s+[A-G][#♯bB♭]?[mM]?(?![A-Za-z0-9#♯]))?' +
  '|(?:UP|DOWN)\\s+\\d{1,2}' +
  '|[+-]\\s*\\d{1,2}' +
  ')\\s*[)\\]]?\\s*',
  'i',
)

// TRANSPOSE wording. A bare number or key letter must end the marker, so
// "TRANSPOSE 2X", "TRANSPOSE A BIT" and "TRANSPOSE AND BUILD" never trigger.
const TR_END = '(?=\\s*(?:\\.?\\s*$|[)\\],\\-–]))'
const TR_SIGNED = '(?:(?:UP|DOWN)\\s*|[+\\-–−]\\s*)\\d{1,2}(?!\\d|\\s*X\\b|\\s*TIMES\\b)'
const TR_KEY = `(?:(?:THE\\s+)?(?:NEW\\s+)?KEY\\s*(?:OF|TO)?\\s*[:\\-–]?\\s*)?["'“‘]?([A-G][#♯b♭]?m?)["'”’]?${TR_END}`
const TR_RE = new RegExp(
  '[(\\[]?\\s*\\bTRANSPOSE\\b\\s*:?\\s*(?:[-–]\\s+(?=[A-Z("\'“‘]))?[(\\[]?\\s*(?:' +
  `(${TR_SIGNED})(?:\\s*[(\\[]?\\s*TO\\s+${TR_KEY})?` +  // 1 amount, 2 key
  `|(?:(?:(?:UP|DOWN)\\s+)?TO\\s+)?${TR_KEY}` +          // 3 key
  `|(\\d{1,2})${TR_END}` +                               // 4 bare amount = up
  ')\\s*[)\\]]?',
  'i',
)
// "+1 TRANSPOSE": the sign must stand alone, so "VERSE-2 TRANSPOSE" is safe.
const TR_PREFIX_RE = /(?:^|[\s(\[])((?:(?:UP|DOWN)\s+|[+\-–−])\d{1,2})\s*TRANSPOSE\b\s*[)\]]?/i
const TR_BARE_RE = /^[^A-Za-z0-9]*TRANSPOSE[^A-Za-z0-9]*$/i

/** "+2" / "UP 2" / "2" → 2, "-1" / "DOWN 1" → -1; 0 when out of range. */
function parseAmount(raw: string): number {
  const n = parseInt(raw.match(/\d+/)?.[0] ?? '', 10)
  if (!(n >= 1 && n <= 11)) return 0
  return /^\s*(?:DOWN|[-–−])/i.test(raw) ? -n : n
}

function shiftKey(from: string | null, semitones: number): string | null {
  return from && semitones !== 0 && keyIndex(from) !== null ? keyAtOffset(from, semitones) : null
}

function keyChangeIn(text: string, keyInForce: string | null): string | null {
  if (!text) return null
  const tr = text.match(TR_RE)
  // A named key always beats an amount
  for (const named of [tr?.[2] ?? tr?.[3], text.match(KC_ABS_RE)?.[1]]) {
    const key = named ? normalizeKeyToken(named) : null
    if (key) return key
  }
  const amount = tr?.[1] ?? tr?.[4] ?? text.match(TR_PREFIX_RE)?.[1]
  if (amount) return shiftKey(keyInForce, parseAmount(amount))
  const rel = text.match(KC_REL_WRAPPED_RE) ?? text.match(KC_REL_AFTER_KEY_RE)
  return rel ? shiftKey(keyInForce, parseAmount(rel[1] ? `${rel[1]} ${rel[2]}` : `${rel[3]}${rel[4]}`)) : null
}

function stripMarker(text: string): string {
  const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').trim()
  let rest = text.replace(TR_RE, ' ').replace(TR_PREFIX_RE, ' ')
  if (rest === text) return tidy(text.replace(KC_STRIP_RE, ' '))
  if (KC_ABS_RE.test(rest)) rest = rest.replace(KC_STRIP_RE, ' ')
  return tidy(rest).replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, '')
}

/** Nothing but marker wording: "+1 Transpose" yes, "TRANSPOSE +2 IN BETWEEN…" no. */
function isOnlyMarker(text: string): boolean {
  const rest = text.replace(TR_RE, ' ').replace(TR_PREFIX_RE, ' ').replace(KC_STRIP_RE, ' ')
  return !/[A-Za-z0-9]/.test(rest)
}

/** The label is just the word TRANSPOSE: the amount is expected in the comments. */
function isBareTranspose(label: string): boolean {
  return TR_BARE_RE.test(label)
}

/**
 * Detect a key-change marker on a section row; clean the label if it carried it.
 * `keyInForce` is the sounding key just before this row. `sharedComment` = the
 * comment cell is merged over several sections.
 */
export function extractKeyChange(
  label: string,
  comments: string,
  keyInForce: string | null,
  sharedComment = false,
): { label: string; key_change: string | null } {
  const fromLabel = keyChangeIn(label, keyInForce)
  if (fromLabel) {
    // A marker on its own row stays visible as an explicit flow step
    return { label: stripMarker(label) || (/TRANSPOSE/i.test(label) ? 'TRANSPOSE' : 'KEY CHANGE'), key_change: fromLabel }
  }
  if (isBareTranspose(label)) {
    // The amount alone is enough here: "+1", "UP 2", "A". Excel stores a typed
    // "+1" as the number 1, which reads as up 1.
    const amount = `TRANSPOSE ${comments}`
    if (isOnlyMarker(amount)) {
      const key = keyChangeIn(amount, keyInForce)
      if (key) return { label, key_change: key }
    }
  }
  const mustBeOnlyMarker = sharedComment || /\bTRANSPOSE\b/i.test(comments)
  if (mustBeOnlyMarker && !isOnlyMarker(comments)) return { label, key_change: null }
  return { label, key_change: keyChangeIn(comments, keyInForce) }
}

function parseTitleScale(raw: string): { title: string; scale: string | null } {
  // Expect: TITLE - SCALE "X"  or  TITLE - SCALE 'X'
  const m = raw.match(/^(.+?)\s*-\s*SCALE\s*["']([^"']+)["']\s*$/i)
  if (m) return { title: m[1].trim(), scale: m[2].trim() }
  return { title: raw, scale: null }
}

export function parseFilename(filename: string): { day_of_week: 'THURSDAY' | 'SATURDAY'; service_date: string } | null {
  const m = filename.match(FILENAME_RE)
  if (!m) return null
  const day = m[1].toUpperCase() as 'THURSDAY' | 'SATURDAY'
  // m[2] is DD-MM-YYYY
  const [dd, mm, yyyy] = m[2].split('-')
  const service_date = `${yyyy}-${mm}-${dd}`
  return { day_of_week: day, service_date }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function parseChart(buffer: any, filename: string): Promise<ParseResult> {
  const meta = parseFilename(filename)
  if (!meta) throw new Error(`Filename does not match expected pattern DAY DD-MM-YYYY CHART.xlsx — got: ${filename}`)

  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  const ws = wb.getWorksheet('Sheet1')
  if (!ws) throw new Error('Sheet1 not found in workbook')

  // --- Classify columns from header row ---
  const headerRow = ws.getRow(1)
  let structureCol = 1 // default: col 1 is always structure
  let commentsCol = -1
  let linkCol = -1
  const instrumentCols: { col: number; name: string }[] = []

  headerRow.eachCell({ includeEmpty: false }, (cell, colNum) => {
    const h = cellText(cell.value).toUpperCase()
    if (colNum === 1) { structureCol = 1; return }
    if (h.includes('COMMENT')) { commentsCol = colNum; return }
    if (h.includes('LINK')) { linkCol = colNum; return }
    if (h) instrumentCols.push({ col: colNum, name: cellText(cell.value).toUpperCase() })
  })

  const instruments = instrumentCols.map(i => i.name)

  // --- Merged comment cells ---
  // ExcelJS repeats a merged value on every row it covers. Relative changes add
  // up, so one written marker must count once: on the TRANSPOSE row(s) it covers,
  // else on the first section it covers.
  const mergeMaster = (cell: ExcelJS.Cell): string | null => (cell.isMerged ? cell.master.address : null)
  const mergedComments = new Map<string, { rows: number; hasTransposeRow: boolean }>()
  if (commentsCol > 0) {
    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      const label = cellText(row.getCell(structureCol).value)
      const master = mergeMaster(row.getCell(commentsCol))
      if (rowNum === 1 || !label || !master) return
      const seen = mergedComments.get(master) ?? { rows: 0, hasTransposeRow: false }
      seen.rows++
      if (isBareTranspose(label)) seen.hasTransposeRow = true
      mergedComments.set(master, seen)
    })
  }

  // --- Walk rows ---
  const songs: ParsedSong[] = []
  let currentSong: ParsedSong | null = null
  // A MEDLEY row's label lists its member songs separated by "/".
  // The medley covers exactly the next N SONG rows, so we count down
  // instead of matching titles (labels can carry typos, e.g. "MIGHT" vs "MIGHTY").
  let currentMedley: string | null = null
  let medleyRemaining = 0
  let songIndex = 0
  let keyInForce: string | null = null // sounding key at this point of the current song
  let countedComments = new Set<string>() // merged comments already read in this song

  ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
    if (rowNum === 1) return

    const colA = cellText(row.getCell(structureCol).value).toUpperCase()
    if (!colA) return // spacer row

    if (colA === 'MEDLEY') {
      currentMedley = cellText(row.getCell(2).value)
      medleyRemaining = currentMedley.split('/').filter(p => p.trim()).length
      if (medleyRemaining === 0) currentMedley = null
      return
    }

    if (colA === 'SONG') {
      const rawTitle = cellText(row.getCell(2).value)
      const { title, scale } = parseTitleScale(rawTitle)

      // Collect any inline URLs on the song row
      const rowUrls: string[] = []
      row.eachCell({ includeEmpty: false }, cell => {
        rowUrls.push(...extractUrls(cellText(cell.value)))
        // Also check hyperlink
        if ((cell as ExcelJS.Cell).hyperlink) rowUrls.push((cell as ExcelJS.Cell).hyperlink as string)
      })
      if (linkCol > 0) {
        const lv = cellText(row.getCell(linkCol).value)
        rowUrls.push(...extractUrls(lv))
      }

      const inMedley = medleyRemaining > 0
      if (inMedley) medleyRemaining--

      currentSong = {
        order_index: songIndex++,
        title,
        scale,
        medley_group: inMedley ? currentMedley : null,
        reference_links: [...new Set(rowUrls.filter(u => u.startsWith('http')))],
        sections: [],
      }
      songs.push(currentSong)
      keyInForce = scale
      countedComments = new Set()

      if (medleyRemaining === 0) currentMedley = null
      return
    }

    // Section row
    if (currentSong) {
      const rawLabel = cellText(row.getCell(structureCol).value) // preserve original case
      const comments = commentsCol > 0 ? cellText(row.getCell(commentsCol).value) : ''
      // Mid-song key change marker (label preferred, comments accepted)
      const master = commentsCol > 0 ? mergeMaster(row.getCell(commentsCol)) : null
      const merged = master ? mergedComments.get(master) : undefined
      const sharedComment = (merged?.rows ?? 0) > 1
      const commentCounts = !sharedComment
        || (merged!.hasTransposeRow ? isBareTranspose(rawLabel) : !countedComments.has(master!))
      if (master) countedComments.add(master)
      const { label, key_change: found } = extractKeyChange(rawLabel, commentCounts ? comments : '', keyInForce, sharedComment)
      // A label cell merged down over several rows is one marker too
      const labelCell = row.getCell(structureCol)
      const key_change = labelCell.isMerged && Number(labelCell.master.row) !== rowNum ? null : found
      if (key_change) keyInForce = key_change

      // Collect inline URLs into the current song
      const inlineUrls: string[] = []
      if (linkCol > 0) {
        const lv = cellText(row.getCell(linkCol).value)
        inlineUrls.push(...extractUrls(lv))
      }
      row.eachCell({ includeEmpty: false }, cell => {
        inlineUrls.push(...extractUrls(cellText(cell.value)))
        if ((cell as ExcelJS.Cell).hyperlink) inlineUrls.push((cell as ExcelJS.Cell).hyperlink as string)
      })
      if (inlineUrls.length) {
        const existing = new Set(currentSong.reference_links)
        inlineUrls.filter(u => u.startsWith('http')).forEach(u => existing.add(u))
        currentSong.reference_links = [...existing]
      }

      const instructions: ParsedInstruction[] = instrumentCols.map(({ col, name }) => {
        const cell = row.getCell(col)
        const text = cellText(cell.value)
        const fill = cell.fill as ExcelJS.Fill & { fgColor?: { argb?: string } }
        const is_intro = fill?.fgColor?.argb === INTRO_ORANGE
        return { instrument: name, text, is_intro }
      })

      currentSong.sections.push({
        order_index: currentSong.sections.length,
        label,
        comments,
        key_change,
        instructions,
      })
    }
  })

  return {
    ...meta,
    source_filename: filename,
    instruments,
    songs,
  }
}
