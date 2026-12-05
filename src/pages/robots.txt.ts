// robots.txt: everything is open to search engines and AI crawlers alike.
import type { APIRoute } from 'astro';
import { abs } from '../data/site';

export const GET: APIRoute = () =>
	new Response(
		`# Search engines and AI assistants are welcome to read and cite this site.
User-agent: *
Allow: /

Sitemap: ${abs('/sitemap.xml')}
`,
		{ headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
	);
