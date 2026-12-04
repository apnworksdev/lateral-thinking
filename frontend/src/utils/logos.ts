export interface ClientLogo {
  src: string;
  alt: string;
  href?: string;
  /** Display width hint (area-based), used as <img width>. */
  width?: number;
  /** Display height hint, used as <img height>. */
  height?: number;
  /** Effective aspect ratio (width/height), ideally after Sanity crop. */
  aspectRatio?: number;
}

/**
 * Fallback logos for About when the Studio has none ("Logos" in the About document).
 * Drop PNG/SVG files in frontend/public/logos/clients/ and list them here, e.g.
 *   { src: "/logos/clients/acme.png", alt: "Acme", aspectRatio: 2.5 },
 * Note: /logos/logo.svg and /logos/mark.svg are the site's own brand marks, not client logos.
 * With no Studio logos and an empty list, About shows grey placeholder tiles.
 */
export const staticClientLogos: ClientLogo[] = [];

/** Number of placeholder tiles shown while there are no real logos. */
export const placeholderLogoCount = 12;
