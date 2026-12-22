import { execFile } from 'node:child_process';

/** A commit that touched a file. */
export interface FileCommit {
	hash: string;
	/** Committer date, in seconds since the epoch. */
	time: number;
	message: string;
	/** `false` when the commit only moved the file, without touching its content. */
	contentChanged: boolean;
}

/** Commits by path relative to the content directory (forward slashes), newest first. */
export type FileHistory = Map<string, FileCommit[]>;

export type GitProblem = 'git-missing' | 'not-a-repository' | 'shallow' | 'git-error';

export class GitError extends Error {
	override name = 'GitError';
	constructor(
		readonly problem: GitProblem,
		message: string
	) {
		super(message);
	}
}

interface GitResult {
	code: number;
	stdout: string;
	stderr: string;
}

function git(cwd: string, args: string[]): Promise<GitResult> {
	return new Promise((resolve, reject) => {
		execFile(
			'git',
			args,
			{
				cwd,
				maxBuffer: 1024 * 1024 * 1024,
				windowsHide: true,
				env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
			},
			(error, stdout, stderr) => {
				if (error && typeof error.code !== 'number') {
					const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
					reject(
						new GitError(
							missing ? 'git-missing' : 'git-error',
							missing ? 'The `git` command was not found.' : `Could not run git: ${error.message}`
						)
					);
					return;
				}
				resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
			}
		);
	});
}

async function gitOrThrow(cwd: string, args: string[]): Promise<string> {
	const result = await git(cwd, args);
	if (result.code !== 0) {
		throw new GitError('git-error', `git ${args[0]} failed: ${result.stderr.trim()}`);
	}
	return result.stdout;
}

/**
 * Read the history of every file in `dir` with a single `git log`.
 *
 * Throws a `GitError` when the history can't be trusted, notably in shallow clones, where git
 * reports every file as added by the oldest fetched commit.
 */
export async function readHistory(dir: string): Promise<FileHistory> {
	const shallow = await git(dir, ['rev-parse', '--is-shallow-repository']);
	if (shallow.code !== 0) {
		const notARepo = shallow.stderr.includes('not a git repository');
		throw new GitError(
			notARepo ? 'not-a-repository' : 'git-error',
			notARepo ? `${dir} is not inside a git repository.` : `git failed: ${shallow.stderr.trim()}`
		);
	}
	if (shallow.stdout.trim() === 'true') {
		throw new GitError(
			'shallow',
			'This is a shallow git clone, so the dates of the pages are unknown. Fetch the full history: ' +
				'set `fetch-depth: 0` in actions/checkout, or run `git fetch --unshallow` before building.'
		);
	}

	// A repository without commits has no history: every file is untracked.
	if ((await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'])).code !== 0) return new Map();

	return parseLog(
		await gitOrThrow(dir, [
			'log',
			'-z',
			'--no-show-signature',
			'--relative',
			'-M',
			'--name-status',
			'--format=%x01%H%x02%ct%x02%B%x03',
			'--',
			'.',
		])
	);
}

/** Parse the output of the `git log` command above. Exported for tests. */
export function parseLog(log: string): FileHistory {
	const history: FileHistory = new Map();
	/** Older name of a file → its name today. `null` marks a file that no longer exists. */
	const names = new Map<string, string | null>();

	for (const record of log.split('\x01').slice(1)) {
		const headerEnd = record.indexOf('\x03');
		const [hash = '', time = '', message = ''] = record.slice(0, headerEnd).split('\x02');
		const tokens = record.slice(headerEnd + 1).split('\0');
		const commit = { hash, time: Number(time), message: message.trim() };

		const add = (path: string, contentChanged: boolean) => {
			const name = names.has(path) ? names.get(path) : path;
			if (name === null || name === undefined) return;
			const commits = history.get(name);
			if (commits) commits.push({ ...commit, contentChanged });
			else history.set(name, [{ ...commit, contentChanged }]);
		};

		const renames: [from: string, to: string][] = [];
		for (let i = 0; i < tokens.length; i++) {
			const status = tokens[i]!.trim();
			if (!status) continue;
			const path = tokens[++i] ?? '';
			if (status.startsWith('R')) {
				const to = tokens[++i] ?? '';
				add(to, status !== 'R100');
				renames.push([path, to]);
			} else if (status === 'D') {
				// Newest first: if the path hasn't been seen yet, the file is gone. Otherwise it was
				// deleted and added again, and what came before belongs to another file.
				names.set(path, null);
			} else {
				add(path, true);
				// The file started here. Anything older at this path was a different file.
				if (status === 'A') names.set(path, null);
			}
		}

		// Read the current names before changing them, so that two files can swap names.
		const targets = renames.map(([, to]) => (names.has(to) ? names.get(to)! : to));
		for (const [, to] of renames) names.set(to, null);
		renames.forEach(([from], index) => {
			const target = targets[index] ?? null;
			// Already seen at its old path, so it was also edited in a branch without the rename.
			const parallel = names.has(from) ? undefined : history.get(from);
			if (parallel && target !== null) {
				const merged = [...parallel, ...(history.get(target) ?? [])];
				history.set(
					target,
					merged.sort((a, b) => b.time - a.time)
				);
				history.delete(from);
			}
			names.set(from, target);
		});
	}

	return history;
}

/** Resolve a commit-ish to its hash and date, or `undefined` if it doesn't exist. */
export async function resolveCommit(
	dir: string,
	ref: string
): Promise<{ hash: string; time: number } | undefined> {
	const result = await git(dir, [
		'log',
		'-1',
		'--no-show-signature',
		'--format=%H %ct',
		'--end-of-options',
		`${ref}^{commit}`,
		'--',
	]);
	if (result.code !== 0) return undefined;
	const [hash, time] = result.stdout.trim().split(' ');
	return hash && time ? { hash, time: Number(time) } : undefined;
}

export async function isAncestor(dir: string, ancestor: string, of: string): Promise<boolean> {
	return (await git(dir, ['merge-base', '--is-ancestor', ancestor, of])).code === 0;
}
