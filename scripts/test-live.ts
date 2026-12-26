/**
 * Pedal, live position, save queue and Home list rules.
 * Run: npm run test:live
 */
import { createPedalGate, pedalAction, pedalKeyLabel } from '../src/lib/pedal'
import { clampPosition, stepSection, stepSong } from '../src/lib/live-position'
import { createLatestSaver } from '../src/lib/latest-saver'
import { groupServices, heroLabel } from '../src/lib/service-groups'
import { homeHrefFor } from '../src/lib/chart-views'

let failures = 0
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok ${msg}`)
  else { failures++; console.error(`  FAIL: ${msg}`) }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

async function main() {
  console.log('pedal keys')
  for (const key of ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'MediaTrackNext', 'MediaNextTrack', 'Right', 'Spacebar'])
    check(pedalAction({ key }) === 'next', `next: ${pedalKeyLabel({ key })}`)
  for (const key of ['ArrowLeft', 'ArrowUp', 'PageUp', 'MediaTrackPrevious', 'MediaPreviousTrack', 'Left'])
    check(pedalAction({ key }) === 'prev', `prev: ${key}`)
  check(pedalAction({ key: 'Unidentified', keyCode: 176 }) === 'next', 'unnamed key falls back to its code')
  check(pedalAction({ key: '', code: 'PageUp' }) === 'prev', 'empty key falls back to the physical key')
  check(pedalAction({ key: 'Enter' }) === null, 'Enter does nothing')
  check(pedalAction({ key: '(', keyCode: 40 }) === null, 'a named key never uses its code')
  check(pedalAction({ key: 'ArrowLeft', altKey: true }) === null, 'browser shortcuts left alone')
  check(pedalKeyLabel({ key: 'Unidentified', keyCode: 176 }) === 'code 176', 'readout shows the code')

  console.log('one press per tap')
  const next = { key: 'ArrowRight' }, prev = { key: 'ArrowLeft' }
  let g = createPedalGate()
  check(g.press(next, 0) === 'next', 'first signal counts')
  check(g.press({ ...next, repeat: true }, 2000) === null, 'marked repeat ignored')
  g = createPedalGate(); g.press(next, 0)
  check([500, 530, 560, 1200].every(t => g.press(next, t) === null), 'held pedal without repeat marks counts once')
  g = createPedalGate(); g.press(next, 0); g.release(next)
  check(g.press(next, 80) === null, 'stutter after release ignored')
  g.release(next)
  check(g.press({ key: 'PageDown' }, 120) === null, 'two "next" keys from one tap count once')
  g.release({ key: 'PageDown' })
  check(g.press(next, 500) === 'next', 'second real tap counts')
  check(g.press(prev, 520) === 'prev', 'stepping straight back counts')

  console.log('live position')
  const counts = [2, 0, 3]
  check(same(stepSong(counts, { song: 0, section: 1 }, 1), { song: 1, section: 0 }), 'pedal: next song, even with no sections')
  check(same(stepSong(counts, { song: 2, section: 2 }, -1), { song: 1, section: 0 }), 'pedal: previous song from mid-song')
  check(stepSong(counts, { song: 2, section: 0 }, 1) === null, 'pedal: stops at the last song')
  check(same(stepSection(counts, { song: 0, section: 1 }, 1), { song: 1, section: 0 }), 'button: into a song with no sections')
  check(same(stepSection(counts, { song: 1, section: 0 }, 1), { song: 2, section: 0 }), 'button: and out again')
  check(same(stepSection(counts, { song: 2, section: 0 }, -1), { song: 1, section: 0 }), 'button: back')
  check(stepSection(counts, { song: 0, section: 0 }, -1) === null, 'button: stops at the start')
  check(same(clampPosition(counts, { song: 9, section: 9 }), { song: 2, section: 2 }), 'shrunk chart is clamped')
  check(same(clampPosition([], { song: 3, section: 1 }), { song: 0, section: 0 }), 'empty chart is safe')

  console.log('save queue')
  const sent: number[] = []
  let inFlight = 0, most = 0
  const slow = createLatestSaver<number>(async v => {
    most = Math.max(most, ++inFlight); await wait(20); inFlight--; sent.push(v); return true
  })
  slow.push(1); slow.push(2); slow.push(3)
  check(slow.busy(), 'busy while saving')
  await wait(80)
  check(same(sent, [1, 3]) && most === 1, 'presses during a save: newest goes next, one at a time')
  check(!slow.busy(), 'idle after')

  let tries = 0
  const settled: boolean[] = []
  const flaky = createLatestSaver<number>(async () => { if (++tries < 3) throw new Error('offline'); return true },
    { retryDelays: [5, 5, 5], onSettled: ok => settled.push(ok) })
  flaky.push(1); await wait(80)
  check(tries === 3 && same(settled, [true]), 'failed save is retried')

  const dead = createLatestSaver<number>(async () => false, { retryDelays: [5], onSettled: ok => settled.push(ok) })
  dead.push(1); await wait(60)
  check(same(settled, [true, false]) && !dead.busy(), 'gives up and says so')

  const seen: number[] = []
  const recover = createLatestSaver<number>(async v => { seen.push(v); return v === 2 }, { retryDelays: [5000] })
  recover.push(1); await wait(10); recover.push(2); await wait(20)
  check(same(seen, [1, 2]), 'a new press does not wait for the retry')

  const stale: number[] = []
  const cancelled = createLatestSaver<number>(async v => { stale.push(v); return false }, { retryDelays: [10] })
  cancelled.push(1); await wait(2); cancelled.cancel(); await wait(40)
  check(same(stale, [1]), 'a cancelled move is never re-sent')

  console.log('home list')
  const S = (service_date: string) => ({ service_date })
  const today = '2026-12-24'
  const g1 = groupServices([S('2026-12-31'), S('2026-12-26'), S(today), S('2026-12-19'), S('2026-12-17')], today)
  check(g1.hero?.service_date === today, 'today is the hero')
  check(same(g1.upcoming.map(s => s.service_date), ['2026-12-26', '2026-12-31']), 'upcoming: soonest first')
  check(same(g1.past.map(s => s.service_date), ['2026-12-19', '2026-12-17']), 'past: latest first')
  check(groupServices([S('2026-12-19')], today).hero === null, 'no hero when nothing is ahead')
  check(heroLabel(today, today) === 'Today' && heroLabel('2026-12-26', today) === 'This week' && heroLabel('2027-01-07', today) === 'Next service', 'hero label')
  const u = (service_id: string) => ({ service_id, service_date: today, status: 'new' as const })
  check(homeHrefFor(null, []) === '/services' && homeHrefFor('t', []) === '/services/t' && homeHrefFor('t', [u('t'), u('x')]) === '/services/t', 'Home tab goes to today')
  check(homeHrefFor('t', [u('x')]) === '/services', 'Home tab goes to the list when the unopened chart is another day')

  if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1) }
  console.log('\nAll live checks passed.')
}
void main()
