// Linijske ikone (24×24, stroke). Dekorativne: aria-hidden.
import type { SVGProps } from 'react';

const make = (d: string | string[]) => (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {(Array.isArray(d) ? d : [d]).map((x, i) => <path key={i} d={x} />)}
  </svg>
);

export const IconHome = make(['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M9.5 21v-6h5v6']);
export const IconPlay = make(['M7 4.5v15l12-7.5z']);
export const IconGrid = make(['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z']);
export const IconSpark = make(['M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4', 'M6 6l2.5 2.5', 'M15.5 15.5 18 18', 'M18 6l-2.5 2.5', 'M8.5 15.5 6 18']);
export const IconUsers = make(['M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19', 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7', 'M20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35', 'M15.5 4.15a3.5 3.5 0 0 1 0 6.7']);
export const IconBookmark = make(['M6 3.5h12V21l-6-4-6 4z']);
export const IconUser = make(['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M4.5 21a7.5 7.5 0 0 1 15 0']);
export const IconShield = make(['M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z', 'M9 12l2 2 4-4']);
export const IconBell = make(['M18 9a6 6 0 1 0-12 0c0 6-2.5 8-2.5 8h17S18 15 18 9', 'M13.7 20.5a2 2 0 0 1-3.4 0']);
export const IconMenu = make(['M4 7h16', 'M4 12h16', 'M4 17h16']);
export const IconSearch = make(['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14', 'M20 20l-4-4']);
export const IconCheck = make(['M5 12.5 10 17.5 19.5 7']);
export const IconHeart = make(['M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20']);
export const IconChat = make(['M4 5h16v11H9l-5 4z']);
export const IconLogout = make(['M15 4h4v16h-4', 'M10 16l-4-4 4-4', 'M6 12h10']);
export const IconImage = make(['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3']);
export const IconTrash = make(['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13']);
export const IconSend = make(['M4 12 20 4l-6 16-3-7z']);
export const IconPlus = make(['M12 5v14', 'M5 12h14']);
export const IconClock = make(['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M12 7v5l3 2']);
export const IconArrow = make(['M5 12h14', 'M13 6l6 6-6 6']);
export const IconBack = make(['M19 12H5', 'M11 6l-6 6 6 6']);
export const IconLock = make(['M6 11h12v10H6z', 'M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11']);
export const IconPin = make(['M9 4h6l-1 5 3 3H7l3-3z', 'M12 15v6']);
export const IconChart = make(['M4 20V4', 'M4 20h16', 'M8 16v-4', 'M12 16V8', 'M16 16v-6']);
export const IconExternal = make(['M14 4h6v6', 'M20 4 11 13', 'M18 14v6H4V6h6']);
