/** Brand themes for the Forms page letterhead. Colors are taken from each brand's logo in Google Drive. */
export type BrandId = 'group' | 'development' | 'consulting' | 'brick' | 'urbancore' | 'skye';

export type Brand = {
  id: BrandId;
  name: string;
  /** Logo shown on the letterhead (served from /public). */
  logo: string;
  /** Logo height on the letterhead, in px. */
  logoHeight: number;
  /** Small caption under a placeholder wordmark, e.g. DEVELOPMENT. */
  tagline?: string;
  /** Heading and label color. */
  ink: string;
  /** Rule under the letterhead, numbered badges, and the brand button. */
  accent: string;
  /** True when no logo was found yet and a placeholder is shown. */
  placeholder?: boolean;
};

export const BRANDS: Brand[] = [
  { id: 'development', name: 'Hanini Development', logo: '/brands/hanini-development.png', logoHeight: 34, tagline: 'DEVELOPMENT', ink: '#2E7D6B', accent: '#2E7D6B', placeholder: true },
  { id: 'group', name: 'Hanini Group', logo: '/hanini-wordmark.png', logoHeight: 34, ink: '#1F4E6E', accent: '#1F4E6E' },
  { id: 'consulting', name: 'Hanini Consulting', logo: '/brands/hanini-consulting.png', logoHeight: 34, tagline: 'CONSULTING', ink: '#6A4C93', accent: '#6A4C93', placeholder: true },
  { id: 'brick', name: 'Brick Studios', logo: '/brands/brick-studios.png', logoHeight: 52, ink: '#AA3232', accent: '#AA3232' },
  { id: 'urbancore', name: 'UrbanCore Builders', logo: '/brands/urbancore.png', logoHeight: 52, ink: '#092D65', accent: '#F16136' },
  { id: 'skye', name: 'Skye Management', logo: '/brands/skye.png', logoHeight: 44, ink: '#7A797A', accent: '#EE8327' },
];

export const DEFAULT_BRAND: BrandId = 'group';

export const brandById = (id: string | null | undefined): Brand => BRANDS.find((b) => b.id === id) || BRANDS.find((b) => b.id === DEFAULT_BRAND)!;

/** CSS variables that recolor the form inputs and the letter preview. */
export const brandVars = (b: Brand) => ({ '--brand-ink': b.ink, '--brand-accent': b.accent } as Record<string, string>);
