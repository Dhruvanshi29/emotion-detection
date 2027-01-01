import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { formatPriceRange } from '../lib/format'

type Summary = {
  id: string
  slug: string
  full_name: string
  title: string
  country_code: string
  city: string | null
  session_price_min: number | null
  session_price_max: number | null
  currency: string
  offers_online: boolean
  offers_in_person: boolean
  accepts_new_clients: boolean
  specializations: string[]
  languages: string[]
}

type ListResp = {
  items: Summary[]
  total: number
  skip: number
  limit: number
}

const SPECIALIZATIONS = [
  'anxiety',
  'burnout',
  'trauma',
  'grief',
  'anger',
  'addiction',
  'couples',
  'family_systems',
  'identity',
  'young_adults',
  'self_esteem',
  'depression',
  'cbt',
  'life_transitions',
  'acculturation',
  'men',
]

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'gu', label: 'ગુજરાતી' },
  { code: 'mr', label: 'मराठी' },
  { code: 'zh', label: '中文' },
  { code: 'pt', label: 'Português' },
]

const COUNTRIES = [
  { code: '', label: 'Any' },
  { code: 'US', label: 'United States' },
  { code: 'IN', label: 'India' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'PT', label: 'Portugal' },
]

function price(t: Summary): string {
  return formatPriceRange(t.session_price_min, t.session_price_max, t.currency)
}

export default function TherapistsPage() {
  // The choices live in the address, so Back and a shared link keep them.
  const [params, setParams] = useSearchParams()
  const choose = (name: string, value: string) =>
    setParams((now) => {
      if (value) now.set(name, value)
      else now.delete(name)
      return now
    }, { replace: true })
  const value = (name: string) => params.get(name) ?? ''

  const [showFilters, setShowFilters] = useState(false)
  const chosen = [...params.keys()].filter((name) => name !== 'q' && name !== 'order').length

  const search = params.toString()
  const list = useQuery({
    queryKey: ['therapists', search],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      // Wait for a pause in typing; the next letter cancels this one.
      await new Promise((resolve) => setTimeout(resolve, 200))
      signal.throwIfAborted()
      return (await api.get<ListResp>('/therapists', { params: { ...Object.fromEntries(params), limit: 50 }, signal })).data
    },
  })
  const items = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const loading = list.isFetching
  const error = list.error ? errorMessage(list.error, 'The directory could not be loaded.') : null

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold mb-1">Find someone to talk to</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-2">
        Browse at your own pace. Results use only the preferences you choose —
        never AI ranking or a clinical referral.
      </p>
      <p className="text-xs italic text-slate-500 mb-6">
        The platform does not endorse, employ, or supervise listed
        professionals. Please independently verify credentials before contacting.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6">
        <aside className="space-y-4">
          <input
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            placeholder="Search name or title"
            value={value('q')}
            onChange={(e) => choose('q', e.target.value)}
          />

          <button
            type="button"
            aria-expanded={showFilters}
            aria-controls="therapist-filters"
            onClick={() => setShowFilters((on) => !on)}
            className="flex w-full items-center justify-between rounded-md border border-slate-300 px-3 py-2 md:hidden dark:border-slate-700"
          >
            Filters and sorting{chosen > 0 && ` (${chosen})`}
            <span aria-hidden="true">{showFilters ? '−' : '+'}</span>
          </button>

          <div id="therapist-filters" className={`space-y-4 md:block ${showFilters ? '' : 'hidden'}`}>
            <div>
              <label htmlFor="therapists-specialization" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Specialization</label>
              <select
                id="therapists-specialization"
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                value={value('specialization')}
                onChange={(e) => choose('specialization', e.target.value)}
              >
                <option value="">Any</option>
                {SPECIALIZATIONS.map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="therapists-language" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Language</label>
              <select
                id="therapists-language"
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                value={value('language')}
                onChange={(e) => choose('language', e.target.value)}
              >
                <option value="">Any</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="therapists-country" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Country</label>
              <select
                id="therapists-country"
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                value={value('country')}
                onChange={(e) => choose('country', e.target.value)}
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="therapists-modality" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Modality</label>
              <select
                id="therapists-modality"
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                value={value('modality')}
                onChange={(e) => choose('modality', e.target.value)}
              >
                <option value="">Any</option>
                <option value="online">Online</option>
                <option value="in_person">In person</option>
              </select>
            </div>

            <div>
              <label htmlFor="therapists-sort" className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-300">Sort</label>
              <select
                id="therapists-sort"
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                value={value('order')}
                onChange={(e) => choose('order', e.target.value)}
              >
                <option value="">Suggested (accepts new first)</option>
                <option value="name">Name (A–Z)</option>
                <option value="price_asc">Price (low to high)</option>
                <option value="price_desc">Price (high to low)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={value('accepts_new_clients') === 'true'}
                onChange={(e) => choose('accepts_new_clients', e.target.checked ? 'true' : '')}
              />
              Accepts new clients
            </label>
          </div>
          {search && (
            <button type="button" onClick={() => setParams({}, { replace: true })} className="rounded-md px-1 text-sm underline">
              Clear filters
            </button>
          )}
        </aside>

        <section>
          {error && (
            <div className="mb-3 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 p-3 text-sm text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}
          <div className="text-xs text-slate-500 mb-2">
            {loading ? 'Loading…' : `${total} result${total === 1 ? '' : 's'}`}
          </div>
          <ul className="space-y-3">
            {items.map((t) => (
              <li
                key={t.id}
                className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-400 dark:hover:border-slate-600"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link
                      to={`/therapists/${t.slug}`}
                      state={{ search }}
                      className="text-lg font-semibold hover:underline after:absolute after:inset-0 after:rounded-xl"
                    >
                      {t.full_name}
                    </Link>
                    <div className="text-sm text-slate-600 dark:text-slate-400">
                      {t.title}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {[t.city, t.country_code].filter(Boolean).join(', ')} · {price(t)}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-xs uppercase rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 px-2 py-0.5">
                      verified
                    </span>
                    {t.accepts_new_clients ? (
                      <span className="text-xs uppercase rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200 px-2 py-0.5">
                        accepting
                      </span>
                    ) : (
                      <span className="text-xs uppercase rounded-full bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 px-2 py-0.5">
                        waitlist
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {t.specializations.slice(0, 5).map((s) => (
                    <span
                      key={s}
                      className="text-xs rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5"
                    >
                      {s.replace(/_/g, ' ')}
                    </span>
                  ))}
                  <span className="text-xs text-slate-500 pl-1">
                    {t.languages.join(' · ')}
                  </span>
                  <span className="text-xs text-slate-500 pl-1">
                    {t.offers_online ? 'online' : ''}
                    {t.offers_online && t.offers_in_person ? ' · ' : ''}
                    {t.offers_in_person ? 'in person' : ''}
                  </span>
                </div>
              </li>
            ))}
            {!loading && items.length === 0 && (
              <li className="text-sm text-slate-500 italic">
                No therapists match these filters.
              </li>
            )}
          </ul>
        </section>
      </div>
    </div>
  )
}
