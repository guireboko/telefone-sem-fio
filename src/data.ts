import type { HrefOptions } from './href.js';
import type { NoticeStrings } from './notice.js';

/** What the plugin computes in Node and hands over to the route middleware. */
export interface NoticeRegistry {
	/** Stale pages by path relative to the Astro project root. */
	pages: Record<string, { source: string; sourceUpdated: string; translationUpdated: string }>;
	sourceLang: string;
	strings: Record<string, NoticeStrings>;
	href: HrefOptions;
}
