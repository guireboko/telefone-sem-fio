export interface HrefOptions {
	base: string;
	format: 'file' | 'directory' | 'preserve';
	trailingSlash: 'always' | 'never' | 'ignore';
}

/** URL of a docs page from its collection ID, in the format Starlight uses for its own links. */
export function pageHref(id: string, { base, format, trailingSlash }: HrefOptions): string {
	const prefix = base.replace(/\/+$/, '');
	const slug = id.replace(/^\/+|\/+$/g, '').replace(/(?:^|\/)index$/, '');
	if (format === 'file') return `${prefix}/${slug || 'index'}.html`;
	const path = slug ? `${prefix}/${slug}` : prefix;
	return trailingSlash === 'never' ? path || '/' : `${path}/`;
}
