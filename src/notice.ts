/** Text of the notice in one language. Plain text: HTML is escaped. */
export interface NoticeStrings {
	/** Short label at the start of the notice. */
	label: string;
	/**
	 * Body of the notice. Placeholders: `{link}` (link to the source page, with its title),
	 * `{language}` (name of the source language), `{sourceDate}` and `{translationDate}`.
	 */
	message: string;
}

export const builtInStrings: Record<string, NoticeStrings> = {
	en: {
		label: 'Outdated translation',
		message:
			'The original page changed on {sourceDate}, after this translation was last updated on {translationDate}. Read the current version in {language}: {link}',
	},
	'pt-BR': {
		label: 'Tradução desatualizada',
		message:
			'A página original mudou em {sourceDate}, depois da última atualização desta tradução, em {translationDate}. Leia a versão atual em {language}: {link}',
	},
};

export interface NoticeData {
	/** Language of the translated page. */
	lang: string;
	sourceLang: string;
	sourceTitle: string;
	sourceHref: string;
	/** ISO dates. */
	sourceUpdated: string;
	translationUpdated: string;
}

/**
 * Pick the strings for a language: exact match, then any region of the same language, then English.
 * Custom strings win over the built-in ones at each step.
 */
export function pickStrings(
	lang: string,
	custom: Record<string, NoticeStrings> = {}
): { lang: string; strings: NoticeStrings } {
	const base = (tag: string) => tag.toLowerCase().split('-')[0];
	const all = [...Object.entries(custom), ...Object.entries(builtInStrings)];
	const [tag, strings] = all.find(([key]) => key.toLowerCase() === lang.toLowerCase()) ??
		all.find(([key]) => base(key) === base(lang)) ??
		all.find(([key]) => base(key) === 'en') ?? ['en', builtInStrings.en!];
	// Keep the language of the page when it is only a different region or casing.
	return { lang: base(tag) === base(lang) ? lang : tag, strings };
}

/** Render the notice as HTML. */
export function renderNotice(data: NoticeData, custom?: Record<string, NoticeStrings>): string {
	const { lang, strings } = pickStrings(data.lang, custom);
	const date = (iso: string) => {
		const text = new Date(iso).toLocaleDateString(lang, { dateStyle: 'long', timeZone: 'UTC' });
		return `<time datetime="${escapeHtml(iso)}">${escapeHtml(text)}</time>`;
	};
	const sourceLang = escapeHtml(data.sourceLang);
	const values: Record<string, string> = {
		link: `<a href="${escapeHtml(data.sourceHref)}" hreflang="${sourceLang}" lang="${sourceLang}" dir="auto">${escapeHtml(data.sourceTitle)}</a>`,
		language: escapeHtml(languageName(data.sourceLang, lang)),
		sourceDate: date(data.sourceUpdated),
		translationDate: date(data.translationUpdated),
	};
	const message = escapeHtml(strings.message).replace(
		/\{(\w+)\}/g,
		(placeholder, name: string) => values[name] ?? placeholder
	);
	return `<div class="telefone-sem-fio" role="note" lang="${escapeHtml(lang)}" dir="auto"><strong>${escapeHtml(strings.label)}:</strong> ${message}</div>`;
}

function languageName(language: string, displayIn: string): string {
	return new Intl.DisplayNames([displayIn], { type: 'language' }).of(language) ?? language;
}

function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}
