import type { ReactNode } from 'react'

export type IconName = 'oggi' | 'cantina' | 'degusta' | 'abbinamenti' | 'altro' | 'mic' | 'camera' | 'plus' | 'glass' | 'bottle' | 'search' | 'image' | 'check'
const ICON_PATHS: Record<IconName, ReactNode> = {
  oggi: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /></>,
  cantina: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  degusta: <><path d="M7 3h10c0 5.2-2.1 8-5 8S7 8.2 7 3Z" /><path d="M12 11v7.5M8 21h8" /></>,
  abbinamenti: <><path d="M7 3v7M4.5 3v4a2.5 2.5 0 0 0 5 0V3M7 10v11" /><path d="M17 3c-1.8 1.6-2.5 4.4-2.5 7 0 2 .9 3 2.5 3v8M17 3v18" /></>,
  altro: <><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  camera: <><path d="M4 8h2.5l1.8-2.5h7.4L17.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13.5" r="3.4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  glass: <><path d="M7 3h10c0 5.2-2.1 8-5 8S7 8.2 7 3Z" /><path d="M12 11v7.5M8 21h8" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m5 17 4.5-4 3 2.5 2.5-2 4 3.5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  bottle: <><path d="M10.5 2.5h3M11 2.5v5c0 1.8-2.5 2.6-2.5 5v9h7v-9c0-2.4-2.5-3.2-2.5-5v-5" /><path d="M8.5 14h7" /></>,
}
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[name]}
    </svg>
  )
}
