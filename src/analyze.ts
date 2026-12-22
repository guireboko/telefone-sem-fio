import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { type FileCommit, isAncestor, readHistory, resolveCommit } from './git.js';

export interface AnalyzeOptions {
	/** Directory with the documentation pages, e.g. `src/content/docs`. */
	contentDir: string;
	/** Directories of the translated locales, e.g. `['pt-br', 'es']`. May include `'root'`. */
	locales: string[];
	/** Directory of the source locale, or `'root'` when source pages have no directory. */
	defaultLocale?: string | undefined;
	/**
	 * Commits to skip, by message. A string matches anywhere in the message, a regular expression
	 * is tested against the full message.
	 */
	ignoreCommits?: (string | RegExp)[] | undefined;
	/** Tolerate a source page up to this many days newer than its translation. Defaults to `0`. */
	thresholdDays?: number | undefined;
}

/**
 * - `stale`: the source page changed after the translation
 * - `fresh`: the translation is up to date, or within the threshold
 * - `ignored`: opted out with `translation.ignore` in the frontmatter
 * - `untracked`: the translation or its source has no commits yet
 * - `orphan`: there is no source page for this translation
 */
export type PageStatus = 'stale' | 'fresh' | 'ignored' | 'untracked' | 'orphan';

export interface PageReport {
	status: PageStatus;
	/** Directory of the locale. */
	locale: string;
	/** Path of the translated page, relative to the content directory. */
	translation: string;
	/** Path of the source page, relative to the content directory. */
	source: string | null;
	/** ISO date of the last commit that counts for the source page. */
	sourceUpdated: string | null;
	/** ISO date of the last commit that counts for the translation, or of its review if newer. */
	translationUpdated: string | null;
	/** Hash of the last commit that counts for the source page. */
	sourceCommit: string | null;
	/** How many commits that count changed the source page since the translation was updated. */
	commitsBehind: number;
}

export interface Report {
	pages: PageReport[];
	/** Problems that did not stop the analysis, such as an invalid `translation.reviewed`. */
	warnings: string[];
}

interface Page {
	/** Path relative to the content directory, with forward slashes. */
	path: string;
	/** Locale directory, or `root`. */
	locale: string;
	/** Path without locale directory, extension and trailing `index`. */
	key: string;
	/** Same as `key`, but based on the `slug` in the frontmatter if there is one. */
	slugKey: string;
	reviewed: string | undefined;
	ignore: boolean;
	warning: string | undefined;
}

const PAGE = /\.(?:markdown|mdown|mkdn|mkd|mdwn|md|mdx|mdoc)$/i;
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** Find which translated pages are older than their source page. */
export async function analyze(options: AnalyzeOptions): Promise<Report> {
	const contentDir = resolve(options.contentDir);
	const source = options.defaultLocale ?? 'root';
	const thresholdDays = options.thresholdDays ?? 0;
	if (!Number.isFinite(thresholdDays) || thresholdDays < 0) {
		throw new RangeError('`thresholdDays` must be a number greater than or equal to 0.');
	}
	const locales = new Set(options.locales.filter((locale) => locale !== source));
	const counts = (commit: FileCommit) =>
		commit.contentChanged && !matches(commit.message, options.ignoreCommits ?? []);

	const pages = await readPages(contentDir, locales, source);
	const history = await readHistory(contentDir);

	const byPath = new Map<string, Page>();
	const bySlug = new Map<string, Page>();
	for (const page of pages) {
		if (page.locale !== source) continue;
		byPath.set(page.key, page);
		bySlug.set(page.slugKey, page);
	}

	/** Commits that count. The one that created the page always does. */
	const meaningful = (path: string) =>
		(history.get(path) ?? []).filter((commit, i, all) => i === all.length - 1 || counts(commit));

	const warnings: string[] = [];
	const reports: PageReport[] = [];

	for (const page of pages) {
		if (page.locale === source) continue;
		if (page.warning) warnings.push(page.warning);

		const original = byPath.get(page.key) ?? bySlug.get(page.slugKey);
		const report: PageReport = {
			status: 'fresh',
			locale: page.locale,
			translation: page.path,
			source: original?.path ?? null,
			sourceUpdated: null,
			translationUpdated: null,
			sourceCommit: null,
			commitsBehind: 0,
		};
		reports.push(report);

		if (!original) {
			report.status = 'orphan';
			continue;
		}
		const sourceCommits = meaningful(original.path);
		const sourceCommit = sourceCommits[0];
		const translationCommit = meaningful(page.path)[0];
		if (sourceCommit) {
			report.sourceCommit = sourceCommit.hash;
			report.sourceUpdated = toIso(sourceCommit.time);
		}
		if (translationCommit) report.translationUpdated = toIso(translationCommit.time);

		if (page.ignore) {
			report.status = 'ignored';
			continue;
		}
		if (!sourceCommit || !translationCommit) {
			report.status = 'untracked';
			continue;
		}

		let updated = translationCommit.time;
		if (page.reviewed !== undefined) {
			const review = await resolveReview(contentDir, page.reviewed);
			if (!review) {
				warnings.push(
					`${page.path}: \`translation.reviewed\` is neither a date nor a known commit: "${page.reviewed}".`
				);
			} else {
				updated = Math.max(updated, review.time);
				// Dates can lie (rebases, clock skew), the commit graph can't.
				if (review.hash && (await isAncestor(contentDir, sourceCommit.hash, review.hash))) {
					updated = Math.max(updated, sourceCommit.time);
				}
			}
			report.translationUpdated = toIso(updated);
		}

		if (sourceCommit.hash === translationCommit.hash) continue;
		report.commitsBehind = sourceCommits.filter((commit) => commit.time > updated).length;
		if (report.commitsBehind > 0 && sourceCommit.time - updated > thresholdDays * 86_400) {
			report.status = 'stale';
		}
	}

	return { pages: reports, warnings };
}

function toIso(seconds: number): string {
	return new Date(seconds * 1000).toISOString();
}

function matches(message: string, patterns: (string | RegExp)[]): boolean {
	// `search` ignores `lastIndex`, so patterns with the `g` flag work too.
	return patterns.some((pattern) =>
		typeof pattern === 'string' ? message.includes(pattern) : message.search(pattern) !== -1
	);
}

async function resolveReview(
	dir: string,
	reviewed: string
): Promise<{ time: number; hash?: string } | undefined> {
	if (/^\d{4}-\d{2}-\d{2}/.test(reviewed)) {
		// A date without time covers that whole day.
		const time = Date.parse(reviewed.length === 10 ? `${reviewed}T23:59:59Z` : reviewed);
		return Number.isNaN(time) ? undefined : { time: Math.floor(time / 1000) };
	}
	return /^[0-9a-f]{4,64}$/i.test(reviewed) ? resolveCommit(dir, reviewed) : undefined;
}

async function readPages(
	contentDir: string,
	locales: Set<string>,
	source: string
): Promise<Page[]> {
	let files: string[];
	try {
		files = await readdir(contentDir, { recursive: true });
	} catch (error) {
		throw new Error(`Could not read the content directory ${contentDir}.`, { cause: error });
	}
	const paths = files
		.map((file) => file.split(sep).join('/'))
		// Like Starlight, skip files starting with an underscore.
		.filter((path) => PAGE.test(path) && !/(?:^|\/)(?:_[^/]*$|\.)/.test(path))
		.sort();

	const hasRoot = source === 'root' || locales.has('root');
	const pages: Page[] = [];
	for (const path of paths) {
		const directory = path.includes('/') ? path.slice(0, path.indexOf('/')) : '';
		const isKnown = locales.has(directory) || directory === source;
		const locale = isKnown ? directory : hasRoot ? 'root' : undefined;
		if (locale === undefined) continue;
		pages.push(await readPage(contentDir, path, locale));
	}
	return pages;
}

async function readPage(contentDir: string, path: string, locale: string): Promise<Page> {
	const page: Page = {
		path,
		locale,
		key: toKey(path.replace(PAGE, ''), locale),
		slugKey: '',
		reviewed: undefined,
		ignore: false,
		warning: undefined,
	};
	page.slugKey = page.key;

	const yaml = FRONTMATTER.exec(await readFile(join(contentDir, path), 'utf8'))?.[1];
	if (!yaml) return page;
	try {
		// The failsafe schema keeps scalars as text: `1234e56` is a commit here, not a number.
		const data: unknown = parseYaml(yaml, { schema: 'failsafe', logLevel: 'error' });
		if (!isRecord(data)) return page;
		if (typeof data.slug === 'string') page.slugKey = toKey(data.slug, locale);
		if (isRecord(data.translation)) {
			const { reviewed, ignore } = data.translation;
			if (typeof reviewed === 'string' && reviewed) page.reviewed = reviewed.trim();
			page.ignore = ignore === 'true';
		}
	} catch {
		page.warning = `${path}: could not parse the frontmatter.`;
	}
	return page;
}

function toKey(path: string, locale: string): string {
	const key = path.replace(/^\/+|\/+$/g, '');
	const withoutLocale =
		locale === 'root'
			? key
			: key === locale
				? ''
				: key.startsWith(`${locale}/`)
					? key.slice(locale.length + 1)
					: key;
	return withoutLocale.replace(/(?:^|\/)index$/, '').toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Path from `root` to a page, in the format Astro uses for `entry.filePath`. */
export function toFilePath(root: string, contentDir: string, page: string): string {
	return relative(root, join(contentDir, page)).split(sep).join('/');
}
