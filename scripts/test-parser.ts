/**
 * Parser regression tests against the real chart files in "Charts Log/".
 * Run: npm run test:parser
 */
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import ExcelJS from 'exceljs'
import { extractKeyChange, parseChart, parseFilename } from '../src/lib/parser'

const CHARTS_DIR = join(process.cwd(), 'Charts Log')

let failures = 0
function check(cond: boolean, msg: string) {
  if (cond) {
    console.log(`  ✓ ${msg}`)
  } else {
    failures++
    console.error(`  ✗ FAIL: ${msg}`)
  }
}

/** Build a real .xlsx (label, comment rows; optional merged ranges) and parse it. */
async function chart(songs: { scale: string; rows: [string, (string | number)?][] }[], merges: string[] = []) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Sheet1')
  ws.addRow(['STRUCTURE', 'DRUMS', 'COMMENTS'])
  songs.forEach((song, i) => {
    ws.addRow(['SONG', `TEST ${i + 1} - SCALE "${song.scale}"`])
    for (const [label, comment] of song.rows) ws.addRow([label, '', comment ?? ''])
  })
  merges.forEach(m => ws.mergeCells(m))
  const parsed = await parseChart(await wb.xlsx.writeBuffer(), 'THURSDAY 31-12-2026 CHART.xlsx')
  return parsed.songs.map(s => s.sections.map(x => `${x.label}:${x.key_change ?? '-'}`).join(' | '))
}

async function main() {
  // ---- Mid-song key-change marker (unit) ----
  console.log('key-change markers')
  const kc = (l: string, c = '', s: string | null = 'G') => extractKeyChange(l, c, s)
  check(kc('LAST CHORUS (KEY A)').key_change === 'A', 'absolute: (KEY A)')
  check(kc('LAST CHORUS (KEY A)').label === 'LAST CHORUS', 'marker stripped from label')
  check(kc('CHORUS - KEY OF Bb').key_change === 'Bb', 'absolute: KEY OF Bb')
  check(kc('CHORUS (KEY BB)').key_change === 'Bb', 'all-caps flat: KEY BB → Bb')
  check(kc('BRIDGE (UP 2)').key_change === 'A', 'relative: (UP 2) from G = A')
  check(kc('CHORUS (+1)').key_change === 'Ab', 'relative: (+1) from G = Ab')
  check(kc('BRIDGE (UP 2)', '', null).key_change === null, 'relative without a scale is ignored')
  check(kc('KEY CHANGE A').label === 'KEY CHANGE' && kc('KEY CHANGE A').key_change === 'A', 'marker on its own row keeps a visible label')
  check(kc('CHORUS', 'KEY CHANGE TO A').key_change === 'A', 'marker in comments works')
  check(kc('CHORUS', 'KEYBOARD LEADS HERE').key_change === null, 'no false positive on KEYBOARD')
  check(kc('BUILD UP 2X').key_change === null, 'no false positive on unwrapped UP 2X')
  check(kc('CHORUS (ALL)').key_change === null, 'no false positive on (ALL)')

  // ---- TRANSPOSE wording ----
  console.log('\ntranspose markers (scale G)')
  const own: [string, string][] = [
    ['Transpose +2', 'A'], ['TRANSPOSE +2', 'A'], ['transpose -1', 'F#'], ['+1 Transpose', 'Ab'],
    ['Transpose up 2', 'A'], ['TRANSPOSE DOWN 1', 'F#'], ['Transpose 2', 'A'], ['Transpose to A', 'A'],
    ['Transpose A', 'A'], ['Transpose to Bb', 'Bb'], ['TRANSPOSE (+2)', 'A'], ['TRANSPOSE: +2', 'A'],
    ['TRANSPOSE TO "A"', 'A'], ['TRANSPOSE TO THE KEY OF A', 'A'], ['TRANSPOSE +2 TO A', 'A'],
  ]
  for (const [text, key] of own) {
    const r = kc(text)
    check(r.key_change === key && r.label === 'TRANSPOSE', `${text} → ${key}, stays as a TRANSPOSE step`)
    check(kc('CHORUS', text).key_change === key, `  same wording alone in the comments`)
  }
  for (const text of ['CHORUS (TRANSPOSE +2)', 'CHORUS - TRANSPOSE UP 2', '+2 TRANSPOSE CHORUS', 'CHORUS TRANSPOSE TO KEY OF A']) {
    const r = kc(text)
    check(r.key_change === 'A' && r.label === 'CHORUS', `${text} → CHORUS in A`)
  }
  for (const c of ['+1 Transpose', '+1', '1', 'UP 1', 'Ab', 'TO Ab', 'KEY Ab']) {
    const r = kc('TRANSPOSE', c)
    check(r.key_change === 'Ab' && r.label === 'TRANSPOSE', `label TRANSPOSE, comment "${c}" → Ab`)
  }
  check(kc('Transpose +2', '+2 Transpose').key_change === 'A', 'label and comment saying the same thing count once')
  check(kc('Transpose +2', '', null).key_change === null, 'relative transpose without a known key is ignored')
  check(kc('Transpose to A', '', null).key_change === 'A', 'named key works without a scale')
  check(kc('CHORUS', 'KEY CHANGE TO A (TRANSPOSE +3)').key_change === 'A', 'a named key beats an amount')

  console.log('\ntranspose false matches')
  for (const c of [
    'ALL INSTRUMENTS TRANSPOSE TO THE KEY OF "A" TO GO BACK TO THE CHORUS',
    'ALL INSTRUMENTS TRANSPOSE TO THE KEY OF A TO GO BACK TO THE CHORUS',
    'TRANSPOSE +2 IN BETWEEN AND CONTINUE CHORUS',
    'LEADER WILL IMMEDIATELY START SINGING THE CHORUS WHERE ALL INSTRUMENTS ARE FORTE. \nTRANSPOSE +2 IN BETWEEN AND CONTINUE CHORUS',
    'NO TRANSPOSE HERE', 'TRANSPOSE',
  ]) {
    check(kc('CHORUS', c).key_change === null, `prose on CHORUS ignored: ${c.slice(0, 60)}`)
    check(kc('TRANSPOSE', c).key_change === null, '  and ignored on a TRANSPOSE row')
  }
  for (const l of ['TRANSPOSE', 'TRANSPOSE A BIT', 'TRANSPOSE AND BUILD', 'TRANSPOSE 2X', 'TRANSPOSE DOWN', 'VERSE-2 TRANSPOSE', 'VERSE 2 TRANSPOSE', 'CHORUS +2']) {
    const r = kc(l)
    check(r.key_change === null && r.label === l, `label left alone: ${l}`)
  }

  console.log('\nKEY CHANGE with an amount')
  check(kc('KEY CHANGE +2 TO G', '', 'F').key_change === 'G' && kc('KEY CHANGE +2 TO G', '', 'F').label === 'KEY CHANGE', 'label is not cut to "HANGE +2 TO G"')
  check(kc('KEY CHANGE (+2)').key_change === 'A' && kc('KEY CHANGE (+2)').label === 'KEY CHANGE', 'KEY CHANGE (+2) keeps its label')

  // ---- Whole charts: rebuilt from the rows that were missed ----
  console.log('\nkey changes through a song')
  const same = (got: string, want: string, msg: string) => check(got === want, `${msg}${got === want ? '' : ` (got ${got})`}`)
  same((await chart([{ scale: 'G', rows: [['VERSE'], ['CHORUS'], ['Transpose +2'], ['CHORUS']] }]))[0],
    'VERSE:- | CHORUS:- | TRANSPOSE:A | CHORUS:-', 'THANK YOU LORD: G, then A from the Transpose row')
  same((await chart([{ scale: 'A', rows: [['CHORUS'], ['TRANSPOSE', '+1 Transpose'], ['CHORUS'], ['TRANSPOSE', '+1 Transpose'], ['CHORUS']] }]))[0],
    'CHORUS:- | TRANSPOSE:Bb | CHORUS:- | TRANSPOSE:B | CHORUS:-', 'GLORY TO THE LAMB: A, Bb, B')
  same((await chart([{ scale: 'G', rows: [['VERSE (UP 2)'], ['BRIDGE (+1)'], ['Transpose -1'], ['OUTRO (KEY G)'], ['TAG (+2)']] }]))[0],
    'VERSE:A | BRIDGE:Bb | TRANSPOSE:A | OUTRO:G | TAG:A', 'each amount counts from the key in force')
  const two = await chart([{ scale: 'G', rows: [['Transpose +2']] }, { scale: 'C', rows: [['Transpose +2']] }])
  same(two.join(' / '), 'TRANSPOSE:A / TRANSPOSE:D', 'the next song starts from its own scale')
  same((await chart([{ scale: 'A', rows: [['TRANSPOSE', 1], ['TRANSPOSE', -2]] }]))[0],
    'TRANSPOSE:Bb | TRANSPOSE:Ab', 'amounts Excel stored as numbers work')

  console.log('\nmerged comments')
  // Row 1 header, row 2 SONG, sections from row 3; comments are column C
  same((await chart([{ scale: 'G', rows: [['VERSE', 'TRANSPOSE +2 IN BETWEEN AND CONTINUE CHORUS'], ['Transpose +2'], ['CHORUS']] }], ['C3:C5']))[0],
    'VERSE:- | TRANSPOSE:A | CHORUS:-', 'merged prose is ignored, the real row counts once')
  same((await chart([{ scale: 'G', rows: [['VERSE', 'GO UP TO KEY OF A AFTER THE BRIDGE'], ['BRIDGE'], ['CHORUS']] }], ['C3:C5']))[0],
    'VERSE:- | BRIDGE:- | CHORUS:-', 'merged KEY prose is ignored')
  same((await chart([{ scale: 'G', rows: [['VERSE', '(+2)'], ['BRIDGE'], ['CHORUS']] }], ['C3:C5']))[0],
    'VERSE:A | BRIDGE:- | CHORUS:-', 'a merged marker counts once')
  same((await chart([{ scale: 'A', rows: [['CHORUS', '+1 Transpose'], ['TRANSPOSE'], ['CHORUS'], ['TRANSPOSE'], ['CHORUS']] }], ['C3:C7']))[0],
    'CHORUS:- | TRANSPOSE:Bb | CHORUS:- | TRANSPOSE:B | CHORUS:-', 'a merged amount lands on the TRANSPOSE rows')

  const files = readdirSync(CHARTS_DIR).filter(f => f.endsWith('.xlsx'))
  check(files.length > 0, `found ${files.length} sample charts`)

  for (const file of files) {
    console.log(`\n${file}`)
    const meta = parseFilename(file)
    check(meta !== null, 'filename parses')
    if (!meta) continue

    const parsed = await parseChart(readFileSync(join(CHARTS_DIR, file)), file)

    check(parsed.songs.length > 0, `${parsed.songs.length} songs`)
    check(parsed.instruments.length > 0, `instruments: ${parsed.instruments.join(', ')}`)
    check(parsed.songs.every(s => s.sections.length > 0), 'every song has sections')
    check(parsed.songs.every(s => s.scale !== null), 'every song has a scale')
    check(
      parsed.songs.every(s => s.sections.every(sec => sec.instructions.length === parsed.instruments.length)),
      'every section has one instruction per instrument'
    )
    // The ingest_chart SQL function requires order_index on every song AND section
    check(
      parsed.songs.every(s =>
        Number.isInteger(s.order_index) &&
        s.sections.every((sec, i) => sec.order_index === i)
      ),
      'songs and sections carry sequential order_index (ingest contract)'
    )

    const introCount = parsed.songs.flatMap(s => s.sections).flatMap(sec => sec.instructions).filter(i => i.is_intro).length
    check(introCount > 0, `${introCount} intro flags (orange cells) detected`)

    // Corpus-wide false-positive net: no historical chart contains key-change
    // markers, so every section must come back key_change === null.
    check(
      parsed.songs.every(s => s.sections.every(sec => sec.key_change === null)),
      'no spurious key changes detected in a real chart'
    )

    // Medley behavior
    const medleySongs = parsed.songs.filter(s => s.medley_group !== null)
    if (file === 'THURSDAY 02-04-2026 CHART.xlsx') {
      // The MEDLEY row lists 5 songs — exactly the first 5 SONG rows belong to it
      check(medleySongs.length === 5, `medley covers exactly 5 songs (got ${medleySongs.length})`)
      check(
        parsed.songs.slice(0, 5).every(s => s.medley_group !== null) &&
        parsed.songs.slice(5).every(s => s.medley_group === null),
        'medley songs are the first 5; the rest are standalone'
      )
    } else if (medleySongs.length > 0) {
      console.log(`  note: ${medleySongs.length} medley songs`)
    }
  }

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(err => {
  console.error('Test run crashed:', err)
  process.exit(1)
})
