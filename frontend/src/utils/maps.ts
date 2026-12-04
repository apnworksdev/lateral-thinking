import { stegaClean } from "@sanity/client/stega";
import type { PortableTextBlock } from "@portabletext/types";

const PHONE = /^\+?[\d\s().-]{6,}$/;

/** Google Maps search URL para una dirección (saltos de línea → comas). */
export function mapsSearchUrl(address: string) {
  const query = address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

type Span = { _type: "span"; _key: string; text: string; marks?: string[] };

/**
 * La dirección vive dentro del texto del Contact en Sanity (email / dirección / teléfono, separados por saltos
 * de línea). Envuelve esas líneas con un enlace a Google Maps sin tocar el contenido mostrado.
 * Si el bloque ya tiene el enlace, o no se reconoce una dirección, devuelve el contenido tal cual.
 */
export function linkAddressToMaps(headline: string | PortableTextBlock[] | undefined) {
  if (!Array.isArray(headline)) return headline;

  return headline.map((block) => {
    if (block._type !== "block" || !Array.isArray(block.children)) return block;
    if ((block.markDefs ?? []).some((def) => String(def.href ?? "").includes("google.com/maps"))) return block;

    const children = block.children as Span[];
    const markDefs = [...(block.markDefs ?? [])];
    const nextChildren: Span[] = [];
    let changed = false;

    for (const child of children) {
      if (changed || child._type !== "span" || (child.marks?.length ?? 0) > 0) {
        nextChildren.push(child);
        continue;
      }

      const lines = stegaClean(child.text).split("\n");
      const phoneIndex = lines.findIndex((line) => PHONE.test(line.trim()));
      const end = phoneIndex === -1 ? lines.length : phoneIndex;
      const start = lines.findIndex((line, index) => index < end && line.trim() !== "");
      // Una dirección real lleva número y, normalmente, más de una palabra.
      const candidate = start === -1 ? "" : lines.slice(start, end).join("\n").trim();
      if (!candidate || !/\d/.test(candidate) || candidate.includes("@")) {
        nextChildren.push(child);
        continue;
      }

      let last = end - 1;
      while (last > start && lines[last]?.trim() === "") last--;

      const before = lines.slice(0, start).join("\n") + (start > 0 ? "\n" : "");
      const addressText = lines.slice(start, last + 1).join("\n");
      const after = lines.slice(last + 1).join("\n");

      const markKey = `maps-${child._key}`;
      markDefs.push({
        _key: markKey,
        _type: "link",
        href: mapsSearchUrl(addressText),
      });

      if (before) nextChildren.push({ ...child, _key: `${child._key}-a`, text: before });
      nextChildren.push({ ...child, _key: `${child._key}-b`, text: addressText, marks: [markKey] });
      if (after) nextChildren.push({ ...child, _key: `${child._key}-c`, text: `\n${after}` });
      changed = true;
    }

    return changed ? { ...block, children: nextChildren, markDefs } : block;
  });
}
