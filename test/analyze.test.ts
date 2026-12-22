import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { type AnalyzeOptions, type PageReport, analyze } from '../src/analyze.js';
import { Repo, page } from './repo.js';

const repos: Repo[] = [];
function repo(options?: { init: boolean }): Repo {
	const created = new Repo(options);
	repos.push(created);
	return created;
}
afterEach(() => {
	for (const created of repos.splice(0)) created.remove();
});

const run = (r: Repo, options: Partial<AnalyzeOptions> = {}) =>
	analyze({ contentDir: r.dir, locales: ['pt-br'], ...options });
async function only(r: Repo, options?: Partial<AnalyzeOptions>): Promise<PageReport> {
	const report = await run(r, options);
	expect(report.pages).toHaveLength(1);
	return report.pages[0]!;
}
/** Source and translation committed together on January 1st. */
function translated(frontmatter = ''): Repo {
	const r = repo();
	r.commit('2026-01-01', 'add', {
		'a.md': page('A'),
		'pt-br/a.md': page('A pt', 'Texto.', frontmatter),
	});
	return r;
}

describe('dates', () => {
	test('same commit is fresh', async () => {
		expect(await only(translated())).toMatchObject({ status: 'fresh', commitsBehind: 0 });
	});

	test('source changed later is stale', async () => {
		const r = translated();
		r.commit('2026-02-01', 'one', { 'a.md': page('A', 'One.') });
		const last = r.commit('2026-03-01', 'two', { 'a.md': page('A', 'Two.') });
		expect(await only(r)).toEqual({
			status: 'stale',
			locale: 'pt-br',
			translation: 'pt-br/a.md',
			source: 'a.md',
			sourceUpdated: '2026-03-01T12:00:00.000Z',
			translationUpdated: '2026-01-01T12:00:00.000Z',
			sourceCommit: last,
			commitsBehind: 2,
		});
	});

	test('translation updated after the source is fresh again', async () => {
		const r = translated();
		r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
		r.commit('2026-02-02', 'translation', { 'pt-br/a.md': page('A', 'Um.') });
		expect((await only(r)).status).toBe('fresh');
	});

	test('threshold tolerates a source up to N days newer', async () => {
		const r = translated();
		r.commit('2026-01-11', 'source', { 'a.md': page('A', 'One.') });
		expect((await only(r, { thresholdDays: 9 })).status).toBe('stale');
		expect((await only(r, { thresholdDays: 10 })).status).toBe('fresh');
		await expect(run(r, { thresholdDays: -1 })).rejects.toThrow(RangeError);
		await expect(run(r, { thresholdDays: Number.NaN })).rejects.toThrow(RangeError);
	});
});

describe('commits that do not count', () => {
	test('ignored by text or regular expression, in source and translation', async () => {
		const r = translated();
		r.commit('2026-02-01', 'fix typo\n\n[skip translation]', { 'a.md': page('A', 'One.') });
		expect((await only(r)).status).toBe('stale');
		expect((await only(r, { ignoreCommits: ['[skip translation]'] })).status).toBe('fresh');
		expect((await only(r, { ignoreCommits: [/^fix TYPO/gi] })).status).toBe('fresh');

		r.commit('2026-03-01', 'real change', { 'a.md': page('A', 'Two.') });
		r.commit('2026-04-01', 'style: format', { 'pt-br/a.md': page('A pt', 'Texto!') });
		expect((await only(r)).status).toBe('fresh');
		expect(await only(r, { ignoreCommits: [/^style:/, 'typo'] })).toMatchObject({
			status: 'stale',
			commitsBehind: 1,
			translationUpdated: '2026-01-01T12:00:00.000Z',
		});
	});

	test('the commit that created a page always counts', async () => {
		const r = translated();
		expect(await only(r, { ignoreCommits: [/./] })).toMatchObject({
			status: 'fresh',
			sourceUpdated: '2026-01-01T12:00:00.000Z',
		});
	});

	test('moving a file does not count, and its history follows it', async () => {
		const r = translated();
		r.git(['mv', 'a.md', 'b.md']);
		r.git(['mv', 'pt-br/a.md', 'pt-br/b.md']);
		r.commit('2026-02-01', 'move');
		expect(await only(r)).toMatchObject({
			status: 'fresh',
			translation: 'pt-br/b.md',
			sourceUpdated: '2026-01-01T12:00:00.000Z',
		});
		r.commit('2026-03-01', 'edit', { 'b.md': page('A', 'New.') });
		expect(await only(r)).toMatchObject({ status: 'stale', commitsBehind: 1 });
	});

	test('an edit on a branch that did not see a rename still counts', async () => {
		const r = translated();
		r.write({ 'a.md': page('A', 'Line.\n'.repeat(30)) });
		r.commit('2026-01-02', 'both', { 'pt-br/a.md': page('A', 'Linha.') });
		r.git(['checkout', '-q', '-b', 'edit']);
		r.commit('2026-03-01', 'edit', { 'a.md': page('A', `${'Line.\n'.repeat(30)}More.`) });
		r.git(['checkout', '-q', 'main']);
		r.git(['mv', 'a.md', 'b.md']);
		r.git(['mv', 'pt-br/a.md', 'pt-br/b.md']);
		r.commit('2026-02-01', 'move');
		r.git(['merge', '-q', '--no-edit', 'edit'], '2026-03-02T12:00:00Z');
		expect(await only(r)).toMatchObject({
			status: 'stale',
			source: 'b.md',
			sourceUpdated: '2026-03-01T12:00:00.000Z',
		});
	});
});

describe('frontmatter', () => {
	test('reviewed on a date', async () => {
		const r = translated('translation:\n  reviewed: 2026-02-01');
		r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
		expect((await only(r)).status).toBe('fresh');
		r.commit('2026-02-02', 'source', { 'a.md': page('A', 'Two.') });
		expect(await only(r)).toMatchObject({
			status: 'stale',
			commitsBehind: 1,
			translationUpdated: '2026-02-01T23:59:59.000Z',
		});
	});

	test('reviewed at a commit', async () => {
		const r = translated();
		const hash = r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
		// Backdated, so that only `reviewed` can make the page fresh.
		r.commit('2026-01-15', 'review', {
			'pt-br/a.md': page('A pt', 'Texto.', `translation:\n  reviewed: ${hash.slice(0, 10)}`),
		});
		expect(await only(r)).toMatchObject({ status: 'fresh', commitsBehind: 0 });
		r.commit('2026-03-01', 'source', { 'a.md': page('A', 'Two.') });
		expect(await only(r)).toMatchObject({ status: 'stale', commitsBehind: 1 });
	});

	test.each(['deadbeef', '1234e56', 'yesterday', '2026-99-99', '--all'])(
		'invalid review "%s" warns and does not hide the change',
		async (reviewed) => {
			const r = translated(`translation:\n  reviewed: ${reviewed}`);
			r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
			const report = await run(r);
			expect(report.pages[0]!.status).toBe('stale');
			expect(report.warnings).toEqual([expect.stringContaining(`"${reviewed}"`)]);
		}
	);

	test('ignore', async () => {
		const r = translated('translation:\n  ignore: true');
		r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
		expect((await only(r)).status).toBe('ignored');
	});

	test('broken YAML warns', async () => {
		const r = translated('foo: [');
		expect((await run(r)).warnings).toEqual(['pt-br/a.md: could not parse the frontmatter.']);
	});
});

describe('pages', () => {
	test('non-root default locale, other extension, index and unknown directories', async () => {
		const r = repo();
		r.commit('2026-01-01', 'add', {
			'404.md': page('404'),
			'en/guide.mdx': page('Guide'),
			'en/x/index.md': page('X'),
			'pt-br/guide.md': page('Guia'),
			'pt-br/x.md': page('X'),
			'pt-br/_draft.md': page('Skipped'),
			'pt-br/image.png': '',
		});
		r.commit('2026-02-01', 'source', {
			'en/guide.mdx': page('Guide', 'One.'),
			'en/x/index.md': page('X', 'One.'),
		});
		const report = await run(r, { defaultLocale: 'en', locales: ['en', 'pt-br'] });
		expect(report.pages.map((p) => [p.translation, p.source, p.status])).toEqual([
			['pt-br/guide.md', 'en/guide.mdx', 'stale'],
			['pt-br/x.md', 'en/x/index.md', 'stale'],
		]);
	});

	test('root can be a translation', async () => {
		const r = repo();
		r.commit('2026-01-01', 'add', { 'a.md': page('A'), 'en/a.md': page('A') });
		r.commit('2026-02-01', 'source', { 'en/a.md': page('A', 'One.') });
		expect(await only(r, { defaultLocale: 'en', locales: ['root'] })).toMatchObject({
			status: 'stale',
			locale: 'root',
			source: 'en/a.md',
		});
	});

	test('pages with different file names are paired by slug', async () => {
		const r = repo();
		r.commit('2026-01-01', 'add', {
			'getting-started.md': page('Start'),
			'pt-br/comecando.md': page('Começando', '', 'slug: pt-br/getting-started'),
		});
		expect(await only(r)).toMatchObject({ status: 'fresh', source: 'getting-started.md' });
	});

	test('orphan and untracked pages', async () => {
		const r = translated();
		r.commit('2026-01-02', 'orphan', { 'pt-br/ação lá.md': page('Só pt') });
		r.write({ 'new.md': page('New'), 'pt-br/new.md': page('Novo') });
		const report = await run(r);
		expect(report.pages.map((p) => [p.translation, p.status])).toEqual([
			['pt-br/a.md', 'fresh'],
			['pt-br/ação lá.md', 'orphan'],
			['pt-br/new.md', 'untracked'],
		]);
	});

	test('a page deleted and written again without a commit is untracked', async () => {
		const r = translated();
		r.git(['rm', '-q', 'pt-br/a.md']);
		r.commit('2026-02-01', 'remove');
		r.write({ 'pt-br/a.md': page('A') });
		expect((await only(r)).status).toBe('untracked');
	});
});

describe('repositories', () => {
	test('content in a subdirectory', async () => {
		const r = repo();
		r.commit('2026-01-01', 'add', {
			'site/docs/a.md': page('A'),
			'site/docs/pt-br/a.md': page('A'),
		});
		r.commit('2026-02-01', 'source', { 'site/docs/a.md': page('A', 'One.') });
		expect((await only(r, { contentDir: `${r.dir}/site/docs` })).status).toBe('stale');
	});

	test('without commits every page is untracked', async () => {
		const r = repo().write({ 'a.md': page('A'), 'pt-br/a.md': page('A') });
		expect((await only(r)).status).toBe('untracked');
	});

	test('a shallow clone is an error, not a wrong answer', async () => {
		const r = translated();
		r.commit('2026-02-01', 'source', { 'a.md': page('A', 'One.') });
		const clone = repo({ init: false });
		clone.git(['clone', '-q', '--depth', '1', pathToFileURL(r.dir).href, '.']);
		await expect(run(clone)).rejects.toMatchObject({
			name: 'GitError',
			problem: 'shallow',
			message: expect.stringContaining('fetch-depth: 0'),
		});
		clone.git(['fetch', '-q', '--unshallow']);
		expect((await only(clone)).status).toBe('stale');
	});

	test('outside of a repository', async () => {
		const r = repo({ init: false }).write({ 'a.md': page('A') });
		await expect(run(r)).rejects.toMatchObject({ problem: 'not-a-repository' });
	});
});
