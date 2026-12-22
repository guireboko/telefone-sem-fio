import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Repo, page } from './repo.js';

/** Builds real Starlight sites, each in its own git repository. */

const project = fileURLToPath(new URL('..', import.meta.url));

// Not in the system temp directory: on Windows it may be on another drive than node_modules, which
// Astro's injected routes don't support. Here the sites also find `astro` in our node_modules.
const parent = join(project, '.tmp');

const siteFiles = {
	'.gitignore': 'node_modules\ndist\n.astro\n',
	'package.json': JSON.stringify({
		type: 'module',
		dependencies: { astro: '*', '@astrojs/starlight': '*', 'telefone-sem-fio': '*' },
	}),
	'src/content.config.ts': `
import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
export const collections = { docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }) };
`,
};

const config = (astro: string, starlight: string, plugin = '') => `
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import telefoneSemFio from 'telefone-sem-fio';
export default defineConfig({
	${astro}
	integrations: [starlight({
		title: 'Site',
		pagefind: false,
		${starlight}
		plugins: [telefoneSemFio(${plugin})],
	})],
});
`;

async function build(repo: Repo): Promise<string> {
	const link = join(repo.dir, 'node_modules/telefone-sem-fio');
	mkdirSync(dirname(link), { recursive: true });
	symlinkSync(project, link, 'junction');
	// Vitest sets these, and Astro would pick them up as `import.meta.env`.
	const { MODE, DEV, PROD, SSR, BASE_URL, NODE_ENV, ...env } = process.env;
	const child = spawn(
		process.execPath,
		[join(project, 'node_modules/astro/bin/astro.mjs'), 'build'],
		{ cwd: repo.dir, env: { ...env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' } }
	);
	let output = '';
	child.stdout.on('data', (chunk) => (output += chunk));
	child.stderr.on('data', (chunk) => (output += chunk));
	const code = await new Promise((resolve) => child.on('close', resolve));
	if (code !== 0) throw new Error(`astro build failed:\n${output}`);
	return output;
}

const read = (repo: Repo, path: string) => readFileSync(join(repo.dir, 'dist', path), 'utf8');

describe('root locale, with a Banner override and route middleware of the site', () => {
	const repo = new Repo({ parent });
	const shallow = new Repo({ init: false, parent });
	let output = '';

	beforeAll(async () => {
		repo.commit('2026-01-02', 'add', {
			...siteFiles,
			'astro.config.mjs': config(
				`base: '/docs',`,
				`locales: {
					root: { label: 'English', lang: 'en' },
					'pt-br': { label: 'Português', lang: 'pt-BR' },
					ja: { label: '日本語' },
				},
				components: { Banner: './src/Banner.astro' },
				routeMiddleware: './src/route.ts',`,
				`{ ignoreCommits: [/^typo/] }`
			),
			'src/Banner.astro': `---
const { banner } = Astro.locals.starlightRoute.entry.data;
---
{banner && <aside class="my-banner" set:html={banner.content} />}`,
			'src/route.ts': `import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
export const onRequest = defineRouteMiddleware(({ locals }) => {
	locals.starlightRoute.head.push({ tag: 'meta', attrs: { name: 'mine', content: 'yes' } });
});`,
			'src/content/docs/index.md': page('Home'),
			'src/content/docs/Guides/First Steps.md': page('First "steps"'),
			'src/content/docs/typo.md': page('Typo'),
			'src/content/docs/draft.md': page('Draft', '', 'draft: true'),
			'src/content/docs/only-en.md': page('Only English'),
			'src/content/docs/pt-br/index.md': page('Início'),
			'src/content/docs/pt-br/Guides/First Steps.md': page(
				'Primeiros passos',
				'Texto.',
				'banner:\n  content: Meu aviso'
			),
			'src/content/docs/pt-br/typo.md': page('Erro'),
			'src/content/docs/pt-br/draft.md': page('Rascunho'),
			'src/content/docs/ja/index.md': page('ホーム', 'x', 'translation:\n  ignore: true'),
			'src/content/docs/ja/Guides/First Steps.md': page('最初'),
		});
		repo.commit('2026-03-05', 'change', {
			'src/content/docs/index.md': page('Home', 'New.'),
			'src/content/docs/Guides/First Steps.md': page('First "steps"', 'New.'),
			'src/content/docs/draft.md': page('Draft', 'New.', 'draft: true'),
			'src/content/docs/only-en.md': page('Only English', 'New.'),
		});
		repo.commit('2026-03-06', 'typo', { 'src/content/docs/typo.md': page('Typo', 'New.') });
		output = await build(repo);
	});
	afterAll(() => {
		repo.remove();
		shallow.remove();
	});

	test('shows the notice in the override, after the banner of the page', () => {
		const html = read(repo, 'pt-br/guides/first-steps/index.html');
		expect(html).toContain(
			'<aside class="my-banner">Meu aviso<div class="telefone-sem-fio" role="note" lang="pt-BR" dir="auto"><strong>Tradução desatualizada:</strong>'
		);
		expect(html).toContain(
			'<a href="/docs/guides/first-steps/" hreflang="en" lang="en" dir="auto">First &quot;steps&quot;</a>'
		);
		expect(html).toContain('<meta name="mine" content="yes"');
		expect(html).not.toContain('sl-banner');
	});

	test('links to the root index', () => {
		expect(read(repo, 'pt-br/index.html')).toContain('<a href="/docs/" hreflang="en"');
		expect(existsSync(join(repo.dir, 'dist/index.html'))).toBe(true);
	});

	test('uses English for a language without strings', () => {
		const html = read(repo, 'ja/guides/first-steps/index.html');
		expect(html).toContain('role="note" lang="en"');
	});

	test.each([
		['source page', 'guides/first-steps/index.html'],
		['fallback page', 'pt-br/only-en/index.html'],
		['ignored commit', 'pt-br/typo/index.html'],
		['ignored page', 'ja/index.html'],
		['draft source', 'pt-br/draft/index.html'],
	])('no notice: %s', (_, path) => {
		expect(read(repo, path)).not.toContain('telefone-sem-fio');
	});

	test('logs a summary', () => {
		expect(output).toContain('4 of 6 translated pages are older than their source.');
	});

	test('a shallow clone warns and shows no notices', async () => {
		shallow.git(['clone', '-q', '--depth', '1', pathToFileURL(repo.dir).href, '.']);
		const log = await build(shallow);
		expect(log).toContain('No outdated-translation notices will be shown. This is a shallow git clone');
		expect(read(shallow, 'pt-br/index.html')).not.toContain('telefone-sem-fio');
	}, 240_000);
});

describe('non-root default locale, file format, default Banner', () => {
	const repo = new Repo({ parent });
	afterAll(() => repo.remove());

	test('links to the page of the default locale', async () => {
		repo.commit('2026-01-02', 'add', {
			...siteFiles,
			'astro.config.mjs': config(
				`build: { format: 'file' },`,
				`defaultLocale: 'pt', locales: { pt: { label: 'Português', lang: 'pt-BR' }, es: { label: 'Español' } },`,
				`{ strings: { es: { label: 'Vieja', message: 'Lea en {language}: {link}' } } }`
			),
			'src/content/docs/pt/guia.md': page('Guia', '', 'slug: pt/outro'),
			'src/content/docs/es/guia.md': page('Guía'),
		});
		repo.commit('2026-03-05', 'change', {
			'src/content/docs/pt/guia.md': page('Guia', 'Novo.', 'slug: pt/outro'),
		});
		await build(repo);
		const html = read(repo, 'es/guia.html');
		expect(html).toMatch(/<div class="sl-banner[^>]*><div class="telefone-sem-fio" role="note" lang="es"/);
		expect(html).toMatch(/<strong>Vieja:<\/strong> Lea en portugués [^<]*Brasil/);
		expect(html).toContain(
			'<a href="/pt/outro.html" hreflang="pt-BR" lang="pt-BR" dir="auto">Guia</a>'
		);
	}, 240_000);
});
