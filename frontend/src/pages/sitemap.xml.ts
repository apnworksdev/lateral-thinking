import type { APIRoute } from "astro";
import { getProjects } from "../utils/sanity";

export const prerender = false;

const STATIC_PATHS = ["/", "/work", "/services", "/about", "/archive", "/contact", "/privacy"];

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Simple sitemap (the site is server-rendered, so @astrojs/sitemap isn't used). */
export const GET: APIRoute = async ({ site, url }) => {
  const origin = (site ?? new URL(url.origin)).origin;

  let projectPaths: string[] = [];
  try {
    const projects = await getProjects();
    projectPaths = projects.flatMap((project) => (project.slug ? [`/work/${project.slug}`] : []));
  } catch {
    // Sanity unreachable: still serve the static routes.
  }

  const urls = [...STATIC_PATHS, ...projectPaths]
    .map((path) => `  <url><loc>${escapeXml(new URL(path, origin).href)}</loc></url>`)
    .join("\n");

  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
