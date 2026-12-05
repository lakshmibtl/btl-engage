// Brihaspathi design tokens — shared across all pages.
// Import in a page with:  import { C, P, G, S } from '../../lib/theme';

export const C = {
  // Surfaces
  bg: '#F5F7FA',
  card: '#ffffff',
  border: '#E2E8F0',
  borderLight: '#EDF2F7',
  borderStrong: '#CBD5E1',

  // Text
  text: '#1e293b',
  heading: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  onDark: '#ffffff',

  // Accents — Brihaspathi royal blue
  primary: '#0047AB',
  primarySoft: '#E8F0FE',
  primaryText: '#0047AB',
  accent: '#2563EB',
  accentSoft: '#DBEAFE',
  indigo: '#0047AB',
  cyan: '#0EA5E9',
  amber: '#f59e0b',
  success: '#10b981',
  successSoft: '#d1fae5',
  danger: '#ef4444',
  dangerSoft: '#fee2e2',
};

// Gradients — hero banner only; buttons/cards use flat colors
export const G = {
  page: '#F5F7FA',
  hero: 'linear-gradient(135deg, #0047AB 0%, #2563EB 55%, #3B82F6 100%)',
  brand: '#0047AB',
  brandPink: 'linear-gradient(135deg, #003580 0%, #0047AB 100%)',
  pink: 'linear-gradient(135deg, #2563EB 0%, #3B82F6 100%)',
  cyan: 'linear-gradient(135deg, #0047AB 0%, #2563EB 100%)',
  fab: '#0047AB',
};

// Shadows — subtle flat corporate
export const S = {
  card: '0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)',
  cardHover: '0 4px 12px rgba(0, 0, 0, 0.1)',
  glow: 'none',
  glowPink: 'none',
};

// Reusable style presets (spread into style props)
export const P = {
  btn: {
    background: C.primary,
    color: '#ffffff',
    border: 'none',
    borderRadius: 8,
    fontWeight: 600,
    cursor: 'pointer',
    boxShadow: 'none',
  },
  btnGhost: {
    background: C.primarySoft,
    color: C.primary,
    border: 'none',
    borderRadius: 8,
    fontWeight: 600,
    cursor: 'pointer',
  },
  btnOutline: {
    background: '#ffffff',
    color: C.primary,
    border: `1px solid ${C.primary}`,
    borderRadius: 8,
    fontWeight: 600,
    cursor: 'pointer',
  },
  hero: {
    background: G.hero,
    color: '#ffffff',
    borderRadius: 12,
    boxShadow: S.card,
  },
  card: {
    background: C.card,
    border: `1px solid ${C.borderLight}`,
    borderRadius: 12,
    boxShadow: S.card,
  },
  glass: {
    background: '#ffffff',
    border: `1px solid ${C.borderLight}`,
    borderRadius: 12,
    boxShadow: S.card,
  },
  chip: {
    background: C.primarySoft,
    color: C.primary,
    borderRadius: 999,
    fontWeight: 600,
  },
  input: {
    border: `1px solid ${C.border}`,
    borderRadius: 8,
    background: '#ffffff',
  },
  gradientText: {
    color: C.primary,
  },
};
