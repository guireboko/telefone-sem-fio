import { describe, expect, test } from 'vitest';
import { type HrefOptions, pageHref } from '../src/href.js';
import { pickStrings, renderNotice } from '../src/notice.js';

const data = {
	lang: 'pt-BR',
	sourceLang: 'en',
	sourceTitle: 'Tips & <Tricks>',
	sourceHref: '/tips/',
	sourceUpdated: '2026-03-05T12:00:00.000Z',
	translationUpdated: '2026-01-02T12:00:00.000Z',
};

describe('renderNotice', () => {
	test('Brazilian Portuguese', () => {
		const html = renderNotice(data);
		expect(html).toContain('role="note" lang="pt-BR"');
		expect(html).toContain('<strong>Tradução desatualizada:</strong>');
		expect(html).toContain('<time datetime="2026-03-05T12:00:00.000Z">5 de março de 2026</time>');
		expect(html).toContain('versão atual em inglês');
		expect(html).toContain(
			'<a href="/tips/" hreflang="en" lang="en" dir="auto">Tips &amp; &lt;Tricks&gt;</a>'
		);
	});

	test('a language without strings gets English, marked as such', () => {
		const html = renderNotice({ ...data, lang: 'ja' });
		expect(html).toContain('lang="en"');
		expect(html).toContain('March 5, 2026');
	});

	test('custom strings are escaped and unknown placeholders are kept', () => {
		const html = renderNotice(data, { 'pt-BR': { label: '<b>', message: '<i> {nope} {link}' } });
		expect(html).toContain('<strong>&lt;b&gt;:</strong> &lt;i&gt; {nope} <a href');
	});
});

test('pickStrings', () => {
	const es = { label: 'es', message: '' };
	expect(pickStrings('es-MX', { es })).toEqual({ lang: 'es-MX', strings: es });
	expect(pickStrings('pt').strings.label).toBe('Tradução desatualizada');
	expect(pickStrings('fr', { en: es })).toEqual({ lang: 'en', strings: es });
	expect(pickStrings('pt-BR', { pt: es }).strings.label).toBe('Tradução desatualizada');
});

test.each<[string, Partial<HrefOptions>, string]>([
	['index', {}, '/'],
	['a/b', {}, '/a/b/'],
	['en/index', { base: '/docs' }, '/docs/en/'],
	['', { base: '/docs/' }, '/docs/'],
	['a', { trailingSlash: 'never' }, '/a'],
	['', { trailingSlash: 'never' }, '/'],
	['', { trailingSlash: 'never', base: '/docs' }, '/docs'],
	['a', { format: 'file', base: '/docs' }, '/docs/a.html'],
	['', { format: 'file' }, '/index.html'],
])('pageHref(%j, %j)', (id, options, expected) => {
	expect(pageHref(id, { base: '/', format: 'directory', trailingSlash: 'ignore', ...options })).toBe(
		expected
	);
});
