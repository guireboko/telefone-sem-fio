# Contributing

You need Node.js 22.23.4 or later and git.

```sh
npm install
npm run typecheck
npm test
```

`npm test` compiles the package and builds real Starlight sites in `.tmp/`, each in its own throwaway
git repository. It never touches your git config.

- `src/git.ts` reads the history, `src/analyze.ts` decides which pages are stale.
- `src/index.ts` is the plugin, `src/middleware.ts` runs for each page, `src/cli.ts` is the command.
- To add a built-in language, add its text to `src/notice.ts`. Please only add languages you speak.

Bug reports are easiest to fix with the output of `npx telefone-sem-fio --json` and the `git log` of
the two files. Please add a test for a change in behavior and a line in `CHANGELOG.md`.
