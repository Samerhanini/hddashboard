/** Brand themes for the Forms page letterhead. Colors are taken from each brand's logo in Google Drive; the three Hanini brands share the main Hanini wordmark and its blue. */
export type BrandId = 'group' | 'development' | 'consulting' | 'brick' | 'urbancore' | 'skye';

export type Brand = {
  id: BrandId;
  name: string;
  /** Two-letter initials shown on the Tier 6 square button. */
  short: string;
  /** Logo shown on the letterhead (served from /public). */
  logo: string;
  /** Logo height on the letterhead, in px. */
  logoHeight: number;
  /** Small caption under the Hanini wordmark, e.g. DEVELOPMENT. */
  tagline?: string;
  /** Heading and label color. */
  ink: string;
  /** Rule under the letterhead, numbered badges, and the brand button. */
  accent: string;
};

export const BRANDS: Brand[] = [
  { id: 'development', name: 'Hanini Development', short: 'HD', logo: '/hanini-wordmark.png', logoHeight: 34, tagline: 'DEVELOPMENT', ink: '#1F4E6E', accent: '#1F4E6E' },
  { id: 'group', name: 'Hanini Group', short: 'HG', logo: '/hanini-wordmark.png', logoHeight: 34, ink: '#1F4E6E', accent: '#1F4E6E' },
  { id: 'consulting', name: 'Hanini Consulting', short: 'HC', logo: '/hanini-wordmark.png', logoHeight: 34, tagline: 'CONSULTING', ink: '#1F4E6E', accent: '#1F4E6E' },
  { id: 'brick', name: 'Brick Studios', short: 'BS', logo: '/brands/brick-studios.png', logoHeight: 52, ink: '#AA3232', accent: '#AA3232' },
  { id: 'urbancore', name: 'UrbanCore Builders', short: 'UC', logo: '/brands/urbancore.png', logoHeight: 52, ink: '#092D65', accent: '#F16136' },
  { id: 'skye', name: 'Skye Management', short: 'SK', logo: '/brands/skye.png', logoHeight: 44, ink: '#7A797A', accent: '#EE8327' },
];

export const DEFAULT_BRAND: BrandId = 'group';

export const brandById = (id: string | null | undefined): Brand => BRANDS.find((b) => b.id === id) || BRANDS.find((b) => b.id === DEFAULT_BRAND)!;

/** CSS variables that recolor the form inputs and the letter preview. */
export const brandVars = (b: Brand) => ({ '--brand-ink': b.ink, '--brand-accent': b.accent } as Record<string, string>);
