# Changelog

## 0.1.1

- The command fails when it compares nothing, for example with a mistyped locale. It reported "0 stale pages".

## 0.1.0

First version.

- Starlight plugin that shows a notice on translated pages older than their source page.
- `translation.reviewed` and `translation.ignore` frontmatter.
- `ignoreCommits`, `thresholdDays` and `strings` options. English and Brazilian Portuguese built in.
- `telefone-sem-fio` command that lists stale pages, with JSON output and exit codes for CI.
