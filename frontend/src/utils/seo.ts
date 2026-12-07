import { stegaClean } from "@sanity/client/stega";
import type { PortableTextBlock } from "@portabletext/types";

export const SITE_NAME = "Lateral Thinking";
export const TITLE_SUFFIX = "— Lateral Thinking";
export const CONTACT_EMAIL = "info@lateralthinking.barcelona";

/** Fallback copy when a page has no editor-provided description. */
export const DEFAULT_DESCRIPTIONS = {
  home: "Lateral Thinking is a creative and experiential agency in Barcelona. We make extraordinary happen: brand experiences, events and content.",
  work: "Selected work by Lateral Thinking: brand experiences, events and creative projects delivered by our Barcelona agency.",
  services:
    "What Lateral Thinking does: creative direction, experiential design, production and content for brands, from our Barcelona agency.",
  about:
    "About Lateral Thinking, a creative and experiential agency in Barcelona that makes extraordinary happen. Meet the team and the clients we work with.",
  archive:
    "Archive of past projects by Lateral Thinking: events, activations and experiences by date, client and location.",
  contact:
    "Contact Lateral Thinking, a creative and experiential agency in Barcelona. Share your idea and let's make it happen.",
} as const;

/** `Work — Lateral Thinking` style titles. */
export function pageTitle(name: string): string {
  return `${name} ${TITLE_SUFFIX}`;
}

/** Plain text from a string or Portable Text blocks (stega markers stripped). */
export function plainText(value?: string | PortableTextBlock[] | null): string | undefined {
  if (!value) return undefined;
  const raw =
    typeof value === "string"
      ? value
      : value
          .flatMap((block) =>
            block._type === "block" && Array.isArray(block.children)
              ? block.children.map((child) => ("text" in child ? String(child.text) : ""))
              : [],
          )
          .join(" ");
  const text = stegaClean(raw).replace(/\s+/g, " ").trim();
  return text || undefined;
}

/** Trims to `max` characters on a word boundary, adding an ellipsis when cut. */
export function truncate(text: string | undefined, max = 155): string | undefined {
  if (!text) return undefined;
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,.;:—–-]+$/, "")}…`;
}

/** First non-empty value, cleaned of stega markers. */
export function firstText(...values: (string | undefined | null)[]): string | undefined {
  for (const value of values) {
    const text = value ? stegaClean(value).trim() : "";
    if (text) return text;
  }
  return undefined;
}
