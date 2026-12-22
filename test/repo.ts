import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Keep the tests, and the code under test, away from the git config of the machine.
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = join(tmpdir(), 'telefone-sem-fio-no-such-config');

/** A throwaway git repository, in the temp directory by default. The identity only exists in the environment. */
export class Repo {
	readonly dir: string;

	constructor({ init = true, parent = tmpdir() } = {}) {
		mkdirSync(parent, { recursive: true });
		this.dir = realpathSync.native(mkdtempSync(join(parent, 'telefone-sem-fio-')));
		if (init) this.git(['init', '-q', '-b', 'main']);
	}

	git(args: string[], date = '2026-01-01T12:00:00Z'): string {
		return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], {
			cwd: this.dir,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
			env: {
				...process.env,
				GIT_AUTHOR_NAME: 'Test',
				GIT_AUTHOR_EMAIL: 'test@example.com',
				GIT_COMMITTER_NAME: 'Test',
				GIT_COMMITTER_EMAIL: 'test@example.com',
				GIT_AUTHOR_DATE: date,
				GIT_COMMITTER_DATE: date,
			},
		}).trim();
	}

	write(files: Record<string, string>): this {
		for (const [path, content] of Object.entries(files)) {
			const file = join(this.dir, path);
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, content);
		}
		return this;
	}

	/** Commit everything at noon UTC of `day` and return the hash. */
	commit(day: string, message = 'update', files: Record<string, string> = {}): string {
		this.write(files);
		this.git(['add', '-A']);
		this.git(['commit', '-q', '-m', message], `${day}T12:00:00Z`);
		return this.git(['rev-parse', 'HEAD']);
	}

	remove(): void {
		rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
	}
}

/** A Markdown page. */
export function page(title: string, body = 'Text.', frontmatter = ''): string {
	return `---\ntitle: ${title}\n${frontmatter ? `${frontmatter}\n` : ''}---\n\n${body}\n`;
}
