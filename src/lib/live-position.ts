/** Moving through a service: by section (the buttons) or by song (the pedal). */
export interface LivePosition { song: number; section: number }

/** A song with no sections yet still counts as one stop. */
const stops = (sectionCounts: number[], song: number) => Math.max(1, sectionCounts[song] ?? 1)

/** Charts can shrink under a live session, so every position is clamped. */
export function clampPosition(sectionCounts: number[], p: LivePosition): LivePosition {
  const song = Math.min(Math.max(0, p.song), Math.max(0, sectionCounts.length - 1))
  return { song, section: Math.min(Math.max(0, p.section), stops(sectionCounts, song) - 1) }
}

/** The next/previous section, crossing into the neighbouring song. Null at the ends. */
export function stepSection(sectionCounts: number[], from: LivePosition, dir: 1 | -1): LivePosition | null {
  const { song, section } = clampPosition(sectionCounts, from)
  const next = section + dir
  if (next >= 0 && next < stops(sectionCounts, song)) return { song, section: next }
  const other = song + dir
  if (other < 0 || other >= sectionCounts.length) return null
  return { song: other, section: dir === 1 ? 0 : stops(sectionCounts, other) - 1 }
}

/** The start of the next/previous song. Null at the ends. */
export function stepSong(sectionCounts: number[], from: LivePosition, dir: 1 | -1): LivePosition | null {
  const song = clampPosition(sectionCounts, from).song + dir
  return song < 0 || song >= sectionCounts.length ? null : { song, section: 0 }
}
