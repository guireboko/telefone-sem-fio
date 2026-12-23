# telefone-sem-fio

**Outdated-translation notices for [Starlight](https://starlight.astro.build) docs.**

*Telefone sem fio* ("cordless phone") is the Brazilian name of the children's game of telephone, where
a message drifts from the original as it is passed on.

Starlight tells readers when a page has not been translated. It says nothing when the translation
exists but the original has changed since, so people follow old instructions without knowing it. This
plugin compares the git history of both files and shows a notice on the translated page, with a link to
the current original:

> **Tradução desatualizada:** A página original mudou em 5 de março de 2026, depois da última
> atualização desta tradução, em 12 de janeiro de 2026. Leia a versão atual em inglês: [Install the CLI](#)

In English:

> **Outdated translation:** The original page changed on March 5, 2026, after this translation was last
> updated on January 12, 2026. Read the current version in …

## Quick start

Requires Starlight 0.43 or later, Astro 7.2.10 or later, and a git repository with its full history.

Not on npm yet. Install the packaged release from GitHub:

```sh
npm install https://github.com/guireboko/telefone-sem-fio/releases/download/v0.1.1/telefone-sem-fio-0.1.1.tgz
```

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import telefoneSemFio from 'telefone-sem-fio';

export default defineConfig({
	integrations: [
		starlight({
			title: 'My Docs',
			locales: {
				root: { label: 'English', lang: 'en' },
				'pt-br': { label: 'Português do Brasil', lang: 'pt-BR' },
			},
			plugins: [telefoneSemFio()],
		}),
	],
});
```

The locales come from your Starlight config, with or without a root locale. The build logs a summary:

```
[telefone-sem-fio] 1 of 3 translated pages are older than their source.
```

### Fetch the full history in CI

Many CI and hosting services make a shallow clone, where the dates of the files are unknown. The plugin
detects this, prints a warning and shows **no** notices rather than wrong ones. On GitHub Actions:

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
```

Elsewhere, look for a "full clone" setting or run `git fetch --unshallow` before the build.

## Options

```js
telefoneSemFio({
	// Commits that don't make a page newer. Text or regular expressions, tested on the full message.
	ignoreCommits: ['[skip translation]', /^(style|chore):/],
	// Show the notice only if the source is more than 7 days newer than the translation.
	thresholdDays: 7,
	// Text for other languages, or to replace the built-in one.
	strings: {
		es: {
			label: 'Traducción desactualizada',
			message: 'El original cambió el {sourceDate}. Lea la versión actual en {language}: {link}',
		},
	},
});
```

- `ignoreCommits` applies to both the source and the translation, so a bulk reformat doesn't make an old
  translation look new. The commit that created a file always counts.
- `thresholdDays` compares the dates of the two last commits, not the date of the build. Default: `0`.
- `strings` are keyed by language tag. `es` also covers `es-MX`. Placeholders: `{link}`, `{language}`,
  `{sourceDate}`, `{translationDate}`. The text is escaped, HTML is not supported. English and Brazilian
  Portuguese are built in, and other languages fall back to English.

## Frontmatter

In a translated page:

```yaml
---
title: Instale a CLI
translation:
  # The source changed, but this translation is still right. A date or a commit hash.
  reviewed: 2026-03-06
---
```

A date covers that whole day in UTC. A commit hash covers everything in the source up to that commit.
The most recent of the review and the last commit of the translation is used, so an old `reviewed` does
no harm.

Use `translation: { ignore: true }` for a page that differs from the source on purpose.

You don't need to change the schema of your content collection.

## Command line

Lists the stale pages, for maintainers and CI:

```console
$ npx telefone-sem-fio --locales pt-br
pt-br/guides/install.mdx
  source       2026-03-05  guides/install.mdx (2 newer commits, last 7bf2330)
  translation  2026-01-12

1 stale page, 2 fresh
```

| Option | |
| --- | --- |
| `--locales <list>` | Locale directories to check, separated by commas. Required |
| `--default-locale <name>` | Directory of the source locale. Default: `root` |
| `--content-dir <path>` | Default: `src/content/docs` |
| `--threshold <days>` | Same as `thresholdDays` |
| `--ignore <pattern>` | Same as `ignoreCommits`: text, or `/regex/flags`. Can be repeated |
| `--json` | Print every page with its status, dates and source commit |
| `--exit-zero` | Exit with 0 even if there are stale pages |

It exits with `0` if no page is stale, `1` if at least one is, and `2` if the check could not run, for
example in a shallow clone or when no translated page has a source. The command doesn't read
`astro.config.mjs`, so repeat your options there.

Git Bash on Windows turns `/regex/` into a file path before the command sees it. Run
`export MSYS_NO_PATHCONV=1` first, or use another shell.

The same check is available in code as `import { analyze } from 'telefone-sem-fio'`.

## How it works

- Pages are paired by path (`guides/a.md` and `pt-br/guides/a.mdx`), then by `slug`.
- Each page is dated by its last commit that counts, using the committer date like Starlight's own
  "Last updated". Pure renames don't count, and history follows them.
- A Starlight route middleware adds the notice to the page's `banner`. No component is replaced. If you
  override `Banner`, your component receives the notice in `banner.content`. A `banner` already in the
  frontmatter is kept, and the notice goes after it.
- The notice has `role="note"`, a text label, real `<time>` elements, and `lang` and `hreflang` on the
  link. Starlight keeps banners out of the search index.

## Limitations

- It compares dates, not meaning. Any commit to the translation, even a typo fix, makes it look current
  unless `ignoreCommits` matches it.
- A translation merged after a source change it didn't include also looks current.
- A page without commits, or whose source is missing or a draft, gets no notice.
- The history is read once when Astro starts. Restart the dev server to see new commits.
- A `Banner` override that doesn't render `banner.content` hides the notice.
- Only the default `src/content/docs` collection is supported, inside your `srcDir`.
- Tested with static builds. On-demand rendering (`prerender: false`) is untested.

## Alternatives

- [Lunaria](https://lunaria.dev) gives maintainers a dashboard of the status of every translation. It
  works well together with this plugin, which talks to readers.
- Starlight's built-in notice covers pages that have no translation at all.
- If you only need it on a few pages, set
  [`banner`](https://starlight.astro.build/reference/frontmatter/#banner) by hand.

## License

[MIT](LICENSE). Built with AI assistance.
