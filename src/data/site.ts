// Facts about the site and its owner, shared by the pages, the metadata
// (titles, Open Graph, JSON-LD) and the machine-readable files
// (llms.txt, sitemap.xml, robots.txt). Change things here, once.

export const SITE = {
	url: 'https://joshuaknauber.com',
	name: 'Joshua Knauber',
	description:
		'Joshua Knauber is a software engineer at Tesla, building Chopstick, Valv, Breadcrumb and Scripting Nodes.',
	image: '/og.jpg',
	imageWidth: 680,
	imageHeight: 357,
	locale: 'en_US',
};

export const PERSON = {
	name: 'Joshua Knauber',
	jobTitle: 'Software Engineer',
	worksFor: 'Tesla',
	email: 'contact@joshuaknauber.com',
	image: '/profile.jpg',
	twitter: '@joshuaKnauber',
};

export const SOCIALS = [
	{ name: 'GitHub', url: 'https://github.com/joshuaKnauber/' },
	{ name: 'LinkedIn', url: 'https://www.linkedin.com/in/joshua-knauber-410b31221/' },
	{ name: 'X', url: 'https://twitter.com/joshuaKnauber' },
];

export const PROJECTS = [
	{ title: 'Chopstick', art: 'chopstick' as const, url: 'https://chopstick.sh', description: 'Mac notch widgets that write themselves, built by your coding agent from what you repeat' },
	{ title: 'Valv', art: 'valv' as const, url: 'https://valv.sh', description: 'Database viewer and OSS library built around working with agents' },
	{ title: 'Breadcrumb', art: 'breadcrumb' as const, url: 'https://breadcrumb.sh', description: 'Simple, open-source LLM tracing application to visualize AI decision-making' },
	{ title: 'Scripting Nodes', art: 'scripting-nodes' as const, url: 'https://scriptingnodes.com/', description: 'Node-based scripting addon for Blender, letting artists write code visually' },
];

/** Pages to list in the sitemap. */
export const PAGES = ['/'];

export const abs = (path: string) => new URL(path, SITE.url).href;
