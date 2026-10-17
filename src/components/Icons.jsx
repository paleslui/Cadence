// Icons.jsx — minimal inline stroke icons, keyed by glyph name. No dependency.
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' };

export function Icon({ name, size = 22 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', ...P };
  switch (name) {
    case 'bell':
      return <svg {...common}><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>;
    case 'book':
      return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>;
    case 'back':
      return <svg {...common}><path d="M15 18l-6-6 6-6" /></svg>;
    case 'up':
      return <svg {...common}><path d="M6 15l6-6 6 6" /></svg>;
    case 'down':
      return <svg {...common}><path d="M6 9l6 6 6-6" /></svg>;
    case 'check':
      return <svg {...common}><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>;
    case 'note':
      return <svg {...common}><path d="M4 4.5A1.5 1.5 0 0 1 5.5 3h9L20 8.5V19.5A1.5 1.5 0 0 1 18.5 21h-13A1.5 1.5 0 0 1 4 19.5z" /><path d="M14 3v5.5H20" /><path d="M8 13h7M8 17h5" /></svg>;
    case 'gear':
      return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
    case 'sun':
      return <svg {...common}><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.1 5.1l1.4 1.4M17.5 17.5l1.4 1.4M18.9 5.1l-1.4 1.4M6.5 17.5l-1.4 1.4" /></svg>;
    case 'moon':
      return <svg {...common}><path d="M20 14.5A8.2 8.2 0 0 1 9.5 4a8.2 8.2 0 1 0 10.5 10.5z" /></svg>;
    case 'calendar':
      return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
    case 'clock':
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'cycle':
      return <svg {...common}><path d="M21 3v6h-6" /><path d="M3 12a9 9 0 0 1 15.5-6.2L21 9" /><path d="M3 21v-6h6" /><path d="M21 12a9 9 0 0 1-15.5 6.2L3 15" /></svg>;
    case 'plus':
      return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
    case 'pin':
      return <svg {...common}><path d="M9 3.5h6l-1 5.5 3.2 3.2H6.8L10 9z" /><path d="M12 12.2V20.5" /></svg>;
    case 'pin-filled':
      return <svg {...common}><path d="M9 3.5h6l-1 5.5 3.2 3.2H6.8L10 9z" fill="currentColor" /><path d="M12 12.2V20.5" /></svg>;
    case 'list':
      return <svg {...common}><path d="M10 6.5h10M10 12h10M10 17.5h10" /><path d="M3.8 6.5l1.4 1.4 2.4-2.6M3.8 12l1.4 1.4 2.4-2.6M3.8 17.5l1.4 1.4 2.4-2.6" /></svg>;
    case 'text':
      return <svg {...common}><path d="M4 6h16M4 10.5h16M4 15h16M4 19.5h9" /></svg>;
    case 'more':
      return <svg {...common}><circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>;
    case 'search':
      return <svg {...common}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>;
    case 'close':
      return <svg {...common}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>;
    case 'check-mark':
      return <svg {...common}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
    default:
      return <svg {...common}><circle cx="12" cy="12" r="9" /></svg>;
  }
}
