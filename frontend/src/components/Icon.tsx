import type { ReactNode } from 'react'

const PATHS = {
  home: <path d="M4 11.5 12 4l8 7.5M6 10v10h12V10M10 20v-6h4v6" />,
  chat: <path d="M4 5h16v11H11l-5 4v-4H4z" />,
  journal: <path d="M5 4h11l3 3v13H5zM9 9h6M9 13h6M9 17h3" />,
  wellness: <path d="M12 20s-8-5-8-11a4.3 4.3 0 0 1 8-2.2A4.3 4.3 0 0 1 20 9c0 6-8 11-8 11z" />,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14c2.2.8 3.5 3 3.5 6" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></>,
  face: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14.5c1.8 2.2 5.2 2.2 7 0M9 9.5v.5M15 9.5v.5" /></>,
  bell: <path d="M6 16V10.5a6 6 0 0 1 12 0V16l1.5 2h-15zM10 20.5h4" />,
  memory: <path d="M7 4h10v16l-5-4-5 4z" />,
  shield: <path d="m12 3 7.5 3v5.5c0 4.5-3 7.8-7.5 9.5-4.5-1.7-7.5-5-7.5-9.5V6zM9 12l2.2 2.2L15.5 10" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c0-4.2 3.300-7 7.5-7s7.5 2.800 7.5 7" /></>,
  signOut: <path d="M14 4H5v16h9M10 12h11M17.5 8.5 21 12l-3.5 3.5" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

/** Always sits beside a visible word or on a labelled button, so it is hidden from screen readers. */
export default function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}
