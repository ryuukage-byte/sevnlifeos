import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'adhan'
import type { UserSettings } from './types'
import { parse, weekday } from './dates'
export interface Prayer { name: string; at_min: number; end_min: number }

/** Menit lokal di zona waktu pengguna, bukan zona perangkat. */
function localMin(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value)
  return g('hour') * 60 + g('minute')
}
/** Lima waktu salat; `end_min` = batas akhir waktunya. Jumat: Zuhur diganti Jumat bila diaktifkan. */
export function prayersFor(date: string, s: UserSettings): Prayer[] {
  if (!s.prayer_enabled) return []
  const params = CalculationMethod[s.prayer_method]()
  params.madhab = s.asr_madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi
  const t = new PrayerTimes(new Coordinates(s.latitude, s.longitude), parse(date), params)
  const m = (d: Date) => localMin(d, s.timezone)
  const fajr = m(t.fajr), rise = m(t.sunrise), dhuhr = m(t.dhuhr), asr = m(t.asr), magh = m(t.maghrib)
  let isha = m(t.isha); if (isha < magh) isha += 1440
  const fri = s.friday_prayer && weekday(date) === 5
  return [
    { name: 'Subuh', at_min: fajr, end_min: rise },
    { name: fri ? 'Jumat' : 'Zuhur', at_min: dhuhr, end_min: asr },
    { name: 'Asar', at_min: asr, end_min: magh },
    { name: 'Magrib', at_min: magh, end_min: isha },
    { name: 'Isya', at_min: isha, end_min: fajr + 1440 },
  ]
}
