import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const dist = resolve("dist");
const renderDir = await mkdtemp(resolve("node_modules/.britium-website-"));

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

try {
  await build({
    configFile: false,
    plugins: [react()],
    build: {
      ssr: "src/website/render.tsx",
      outDir: renderDir,
      copyPublicDir: false,
    },
  });
  const { renderWebsite, publicRoutes, SITE_ORIGIN } = await import(pathToFileURL(join(renderDir, "render.js")).href);
  const template = await readFile(join(dist, "website.html"), "utf8");
  if (!template.includes("<!-- website-metadata -->") || !template.includes("<!-- website-content -->")) {
    throw new Error("Public website HTML is missing its prerender placeholders.");
  }

  for (const page of publicRoutes) {
    const title = escapeHtml(page.title);
    const description = escapeHtml(page.description);
    const canonical = SITE_ORIGIN + page.path;
    const image = SITE_ORIGIN + "/website-media/fleet-twilight.webp";
    const metadata = [
      ...(page.path === "/" ? ['<meta name="business-profile-verification" content="R__daIEuV-wx4ZoFJehnsFcMQo9er8lC9BpFkbER_i8">'] : []),
      `<title>${title}</title>`,
      `<meta name="description" content="${description}">`,
      `<link rel="canonical" href="${canonical}">`,
      '<meta property="og:type" content="website">',
      `<meta property="og:title" content="${title}">`,
      `<meta property="og:description" content="${description}">`,
      `<meta property="og:url" content="${canonical}">`,
      `<meta property="og:image" content="${image}">`,
      '<meta name="twitter:card" content="summary_large_image">',
    ].join("\n    ");
    const html = template
      .replace("<!-- website-metadata -->", () => metadata)
      .replace("<!-- website-content -->", () => renderWebsite(page.path));
    const file = page.path === "/" ? "website-home.html" : page.path.slice(1) + ".html";
    await writeFile(join(dist, file), html);
  }

  const urls = publicRoutes.map(page => `  <url><loc>${SITE_ORIGIN}${page.path}</loc></url>`);
  await writeFile(join(dist, "sitemap.xml"), [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n"));
  await writeFile(join(dist, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);

  await rename(join(dist, "index.html"), join(dist, "enterprise.html"));
  await rename(join(dist, "website-home.html"), join(dist, "index.html"));
  await rm(join(dist, "website.html"));
} finally {
  await rm(renderDir, { recursive: true, force: true });
}
