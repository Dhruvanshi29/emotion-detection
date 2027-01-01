type Line = { name: string; call: string; text?: string; note: string }
type Country = { country: string; emergency: string; lines: Line[] }

const LIFELINE_988: Line = { name: '988 Lifeline', call: '988', text: '988', note: 'Free, day and night' }
const SAMARITANS: Line = { name: 'Samaritans', call: '116 123', note: 'Free, day and night' }

const US: Country = { country: 'the United States', emergency: '911', lines: [LIFELINE_988] }
const CA: Country = { country: 'Canada', emergency: '911', lines: [LIFELINE_988] }
const IN: Country = { country: 'India', emergency: '112', lines: [{ name: 'Tele-MANAS', call: '14416', note: 'Free, day and night, in many languages' }] }
const GB: Country = { country: 'the United Kingdom', emergency: '999', lines: [SAMARITANS] }
const IE: Country = { country: 'Ireland', emergency: '112', lines: [SAMARITANS] }
const AU: Country = { country: 'Australia', emergency: '000', lines: [{ name: 'Lifeline', call: '13 11 14', note: 'Day and night' }] }

// Only numbers checked against an official source belong here. Everywhere else
// gets the worldwide directory rather than a guess.
const ZONES: [RegExp, Country][] = [
  [/^Asia\/(Kolkata|Calcutta)$/, IN],
  [/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$/, GB],
  [/^Europe\/Dublin$/, IE],
  [/^Australia\//, AU],
  [/^(Canada\/|America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Moncton|Whitehorse|Yellowknife|Iqaluit|Glace_Bay|Goose_Bay)$)/, CA],
  [/^(US\/|Pacific\/Honolulu$|America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Juneau|Sitka|Nome|Menominee|Adak|Indiana\/|Kentucky\/|North_Dakota\/))/, US],
]

/** Where the device is now, judged by its clock: no location permission needed. */
export function localHelp(zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Country | null {
  return ZONES.find(([pattern]) => pattern.test(zone ?? ''))?.[1] ?? null
}
