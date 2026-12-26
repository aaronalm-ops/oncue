/** Splits the Home list: the next service up top, then the rest of the
 *  upcoming ones (soonest first), then the past (latest first). */
export function groupServices<T extends { service_date: string }>(services: T[], today: string) {
  const upcoming = services
    .filter(s => s.service_date >= today)
    .sort((a, b) => a.service_date.localeCompare(b.service_date))
  const past = services
    .filter(s => s.service_date < today)
    .sort((a, b) => b.service_date.localeCompare(a.service_date))
  return { hero: upcoming[0] ?? null, upcoming: upcoming.slice(1), past }
}

/** The small line above the hero's date. Dates are YYYY-MM-DD. */
export function heroLabel(date: string, today: string): string {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 7 ? 'This week' : 'Next service'
}
