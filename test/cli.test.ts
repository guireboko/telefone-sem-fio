import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Repo, page } from './repo.js';

const bin = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
let repo: Repo;

beforeAll(() => {
	repo = new Repo();
	repo.commit('2026-01-02', 'add', {
		'src/content/docs/a.md': page('A'),
		'src/content/docs/pt-br/a.md': page('A'),
	});
	repo.commit('2026-03-05', 'docs: change', { 'src/content/docs/a.md': page('A', 'New.') });
});
afterAll(() => repo.remove());

function cli(...args: string[]) {
	const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], {
		cwd: repo.dir,
		encoding: 'utf8',
	});
	return { status, stdout, stderr };
}

test('lists stale pages and exits with 1', () => {
	const { status, stdout } = cli('--locales', 'pt-br');
	expect(status).toBe(1);
	expect(stdout).toMatch(/^pt-br\/a\.md\n {2}source {7}2026-03-05 {2}a\.md \(1 newer commit, last \w{7}\)/);
	expect(stdout).toContain('1 stale page\n');
});

test('--json and --exit-zero', () => {
	const { status, stdout } = cli('--locales', 'pt-br', '--json', '--exit-zero');
	expect(status).toBe(0);
	expect(JSON.parse(stdout)).toMatchObject({
		pages: [{ status: 'stale', translation: 'pt-br/a.md' }],
		warnings: [],
	});
});

test('--ignore and --threshold', () => {
	expect(cli('--locales', 'pt-br', '--ignore', 'nope', '--ignore', '/^DOCS:/i').status).toBe(0);
	expect(cli('--locales', 'pt-br', '--threshold', '365').status).toBe(0);
});

test('a locale without pages is a warning', () => {
	expect(cli('--locales', 'pt-br,ptbr').stderr).toContain('No pages found for the locale "ptbr"');
});

test.each([
	[[], 'Missing --locales'],
	[['--locales', 'pt-br', '--threshold', 'soon'], 'thresholdDays'],
	[['--locales', 'pt-br', '--threshold', ''], 'thresholdDays'],
	[['--locales', 'pt-br', '--content-dir', 'nope'], 'content directory'],
	[['--locales', 'pt-br', '--ignore', '/(/'], 'regular expression'],
	[['--locales', 'pt-br', '--ignore', ''], '--ignore'],
	[['--locales', 'ptbr'], 'Nothing to compare'],
	[['--locales', 'pt-br', '--default-locale', 'en'], 'Nothing to compare'],
	[['--unknown'], 'Unknown option'],
])('%j is an error with exit code 2', (args, message) => {
	const { status, stdout, stderr } = cli(...args);
	expect(status).toBe(2);
	expect(stdout).toBe('');
	expect(stderr).toContain(message);
});
