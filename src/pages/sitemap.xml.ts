// sitemap.xml: every page, built from the list in src/data/site.ts.
import type { APIRoute } from 'astro';
import { PAGES, abs } from '../data/site';

export const GET: APIRoute = () => {
	const urls = PAGES.map((path) => `  <url><loc>${abs(path)}</loc></url>`).join('\n');
	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`,
		{ headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
	);
};
