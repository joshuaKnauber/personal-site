// llms.txt (https://llmstxt.org): a short, plain summary of the site for
// language models and AI assistants, built from src/data/site.ts.
import type { APIRoute } from 'astro';
import { SITE, PERSON, SOCIALS, PROJECTS, abs } from '../data/site';

export const GET: APIRoute = () => {
	const body = `# ${SITE.name}

> ${PERSON.name} is a ${PERSON.jobTitle.toLowerCase()} at ${PERSON.worksFor}. This is a personal site: a few projects and ways to get in touch.

The homepage is an illustrated, scroll-driven scene from space down to a mountain meadow, with short text placed along the way.

## Projects

${PROJECTS.map((p) => `- [${p.title}](${p.url}): ${p.description}`).join('\n')}

## Contact

- Email: ${PERSON.email}
${SOCIALS.map((s) => `- ${s.name}: ${s.url}`).join('\n')}

## Optional

- [Homepage](${abs('/')})
`;
	return new Response(body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
