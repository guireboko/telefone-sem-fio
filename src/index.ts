import { fileURLToPath } from 'node:url';
import type { StarlightPlugin } from '@astrojs/starlight/types';
import { type AnalyzeOptions, analyze, toFilePath } from './analyze.js';
import type { NoticeRegistry } from './data.js';
import { GitError } from './git.js';
import type { NoticeStrings } from './notice.js';

export { analyze } from './analyze.js';
export type { AnalyzeOptions, PageReport, PageStatus, Report } from './analyze.js';
export { GitError } from './git.js';
export type { GitProblem } from './git.js';
export type { NoticeStrings } from './notice.js';

export interface TelefoneSemFioOptions
	extends Pick<AnalyzeOptions, 'ignoreCommits' | 'thresholdDays'> {
	/**
	 * Text of the notice by language tag, e.g. `{ es: { label: '…', message: '…' } }`. English and
	 * Brazilian Portuguese are built in. Languages without strings use English.
	 */
	strings?: Record<string, NoticeStrings>;
}

const VIRTUAL_ID = 'virtual:telefone-sem-fio/data';

/** Starlight plugin that tells readers when a translated page is older than its source page. */
export default function telefoneSemFio(options: TelefoneSemFioOptions = {}): StarlightPlugin {
	return {
		name: 'telefone-sem-fio',
		hooks: {
			async 'config:setup'({ config, astroConfig, command, logger, addIntegration, addRouteMiddleware }) {
				if (command !== 'dev' && command !== 'build') return;

				const locales = config.locales ?? {};
				const defaultLocale = config.defaultLocale ?? 'root';
				const translated = Object.keys(locales).filter((locale) => locale !== defaultLocale);
				if (translated.length === 0) {
					logger.info('There is only one locale, so there are no translations to check.');
					return;
				}

				const root = fileURLToPath(astroConfig.root);
				const contentDir = fileURLToPath(new URL('./content/docs/', astroConfig.srcDir));
				const pages: NoticeRegistry['pages'] = {};
				try {
					const report = await analyze({
						contentDir,
						locales: translated,
						defaultLocale,
						ignoreCommits: options.ignoreCommits,
						thresholdDays: options.thresholdDays,
					});
					for (const warning of report.warnings) logger.warn(warning);
					for (const page of report.pages) {
						if (page.status !== 'stale') continue;
						pages[toFilePath(root, contentDir, page.translation)] = {
							source: toFilePath(root, contentDir, page.source!),
							sourceUpdated: page.sourceUpdated!,
							translationUpdated: page.translationUpdated!,
						};
					}
					logger.info(
						`${Object.keys(pages).length} of ${report.pages.length} translated pages are older than their source.`
					);
				} catch (error) {
					if (!(error instanceof GitError)) throw error;
					logger.warn(`No outdated-translation notices will be shown. ${error.message}`);
				}
				if (Object.keys(pages).length === 0) return;

				const registry: NoticeRegistry = {
					pages,
					sourceLang:
						locales[defaultLocale]?.lang ?? (defaultLocale === 'root' ? 'en' : defaultLocale),
					strings: options.strings ?? {},
					href: {
						base: astroConfig.base,
						format: astroConfig.build.format,
						trailingSlash: astroConfig.trailingSlash,
					},
				};
				addRouteMiddleware({ entrypoint: 'telefone-sem-fio/middleware' });
				addIntegration({
					name: 'telefone-sem-fio',
					hooks: {
						'astro:config:setup': ({ updateConfig }) => {
							updateConfig({
								vite: {
									// The middleware imports virtual modules, so Vite has to process it.
									ssr: { noExternal: ['telefone-sem-fio'] },
									plugins: [
										{
											name: 'telefone-sem-fio',
											resolveId: (id) => (id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : undefined),
											load: (id) =>
												id === `\0${VIRTUAL_ID}`
													? `export default ${JSON.stringify(registry)};`
													: undefined,
										},
									],
								},
							});
						},
					},
				});
			},
		},
	};
}
