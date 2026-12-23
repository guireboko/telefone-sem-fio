#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { type PageReport, type Report, analyze } from './analyze.js';
import { GitError } from './git.js';

const HELP = `telefone-sem-fio: list translated pages that are older than their source page

Usage
  telefone-sem-fio --locales pt-br,es [options]

Options
  --locales <list>         Locale directories to check, separated by commas (required)
  --default-locale <name>  Directory of the source locale (default: root)
  --content-dir <path>     Directory with the pages (default: src/content/docs)
  --threshold <days>       Tolerate a source up to this many days newer (default: 0)
  --ignore <pattern>       Skip commits whose message has this text, or matches /regex/flags.
                           Can be repeated
  --json                   Print the full report as JSON
  --exit-zero              Exit with 0 even if there are stale pages
  -h, --help               Show this help

Exit codes
  0  no stale pages
  1  at least one stale page
  2  the check could not run (wrong usage, no pages to compare, no git history, shallow clone)
`;

function parsePattern(pattern: string): string | RegExp {
	// Every message contains the empty text, so an unset variable in CI would skip all commits.
	if (pattern === '') throw new Error('--ignore needs a text or a /regex/.');
	const regex = /^\/(.+)\/([a-z]*)$/s.exec(pattern);
	return regex ? new RegExp(regex[1]!, regex[2]) : pattern;
}

function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function format(report: Report): string {
	const by = (status: PageReport['status']) => report.pages.filter((p) => p.status === status);
	const stale = by('stale');
	const lines: string[] = [];
	for (const page of stale) {
		lines.push(
			page.translation,
			`  source       ${page.sourceUpdated!.slice(0, 10)}  ${page.source} (${plural(page.commitsBehind, 'newer commit')}, last ${page.sourceCommit!.slice(0, 7)})`,
			`  translation  ${page.translationUpdated!.slice(0, 10)}`,
			''
		);
	}
	const others = (['fresh', 'ignored', 'untracked', 'orphan'] as const)
		.map((status) => [by(status).length, status] as const)
		.filter(([count]) => count > 0)
		.map(([count, status]) => `${count} ${status === 'orphan' ? 'without source' : status}`);
	lines.push([`${plural(stale.length, 'stale page')}`, ...others].join(', '));
	return lines.join('\n');
}

async function main(): Promise<number> {
	const { values } = parseArgs({
		options: {
			locales: { type: 'string' },
			'default-locale': { type: 'string', default: 'root' },
			'content-dir': { type: 'string', default: 'src/content/docs' },
			threshold: { type: 'string', default: '0' },
			ignore: { type: 'string', multiple: true, default: [] },
			json: { type: 'boolean', default: false },
			'exit-zero': { type: 'boolean', default: false },
			help: { type: 'boolean', short: 'h', default: false },
		},
	});
	if (values.help) {
		process.stdout.write(HELP);
		return 0;
	}
	const locales = (values.locales ?? '')
		.split(',')
		.map((locale) => locale.trim())
		.filter(Boolean);
	if (locales.length === 0) {
		throw new Error('Missing --locales, e.g. --locales pt-br,es. See --help.');
	}

	const report = await analyze({
		contentDir: values['content-dir'],
		locales,
		defaultLocale: values['default-locale'],
		thresholdDays: values.threshold.trim() === '' ? Number.NaN : Number(values.threshold),
		ignoreCommits: values.ignore.map(parsePattern),
	});
	for (const locale of locales) {
		// Most likely a typo, which would otherwise pass in CI.
		if (locale !== values['default-locale'] && !report.pages.some((p) => p.locale === locale)) {
			report.warnings.push(`No pages found for the locale "${locale}".`);
		}
	}
	for (const warning of report.warnings) console.error(`warning: ${warning}`);
	if (!report.pages.some((page) => page.source !== null)) {
		throw new Error(
			`Nothing to compare: no page of ${locales.join(', ')} has a source page in "${values['default-locale']}". ` +
				'Check --locales, --default-locale and --content-dir.'
		);
	}
	console.log(values.json ? JSON.stringify(report, null, 2) : format(report));
	return report.pages.some((page) => page.status === 'stale') && !values['exit-zero'] ? 1 : 0;
}

try {
	process.exitCode = await main();
} catch (error) {
	const message = error instanceof Error ? error.message : String(error);
	console.error(`error: ${message}`);
	if (error instanceof GitError && error.problem === 'shallow') {
		console.error('No page was checked.');
	}
	process.exitCode = 2;
}
