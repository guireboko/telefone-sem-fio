import { type StarlightRouteData, defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { getCollection } from 'astro:content';
import registry from 'virtual:telefone-sem-fio/data';
import { pageHref } from './href.js';
import { renderNotice } from './notice.js';

/**
 * Adds the notice to the page's `banner`. Starlight, or the site's own `Banner` override, renders
 * it, so no component is replaced. Starlight hands each request its own copy of the route data.
 */
export const onRequest = defineRouteMiddleware(async (context) => {
	const route = context.locals.starlightRoute;
	const page = registry.pages[route.entry.filePath];
	// A fallback page already shows the source content.
	if (!page || route.isFallback) return;

	const entries: StarlightRouteData['entry'][] = await getCollection('docs');
	const source = entries.find((entry) => entry.filePath === page.source);
	// Drafts are not published, there would be nothing to link to.
	if (!source || (import.meta.env.MODE === 'production' && source.data.draft)) return;

	const notice = renderNotice(
		{
			lang: route.lang,
			sourceLang: registry.sourceLang,
			sourceTitle: source.data.title,
			sourceHref: pageHref(source.id, registry.href),
			sourceUpdated: page.sourceUpdated,
			translationUpdated: page.translationUpdated,
		},
		registry.strings
	);
	const { data } = route.entry;
	data.banner = { ...data.banner, content: `${data.banner?.content ?? ''}${notice}` };
});
