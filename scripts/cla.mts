// Checks that everybody who wrote a pull request signed the CLA, and records the signature of whoever comments the
// sign-off phrase. Signatures live in the `cla-signatures` branch of this repository: no external service.
//
// It runs with write permissions on pull requests from anyone, so it only reads GitHub's API: never the code, the
// title or the messages of the pull request.
//
// Usage (from .github/workflows/cla.yml): node scripts/cla.mts
import { readFileSync } from "node:fs";

export const SIGN_OFF = "I have read the CLA Document and I hereby sign the CLA";

const API = "https://api.github.com";
const SIGNATURES_BRANCH = "cla-signatures";
const SIGNATURES_PATH = "signatures/version1/cla.json";
const DOCUMENT_URL = "https://github.com/devultur/devultur/blob/main/CLA.md";
const STATUS_CONTEXT = "CLA";
/** Marks the bot's comment, so a pull request gets it once. */
const COMMENT_MARK = "<!-- cla -->";
const ACTIONS_BOT_ID = 41898282;
/**
 * The maintainer, and the bots that act for them, by number: a login can change hands. `claude` is the AI author of some
 * of the maintainer's commits.
 */
const EXEMPT_IDS = new Set([
	20970325, // demarchenac
	81847, // claude
	49699333, // dependabot[bot]
	ACTIONS_BOT_ID, // github-actions[bot]
	49419645, // changeset-bot[bot]
]);
/** An AI agent that commits with an account that isn't marked as a bot. */
const CURSOR_AGENT_ID = 199161495;
/** GitHub lists no more commits than these. */
const MAX_COMMITS = 250;
const PAGE_SIZE = 100;
const SAVE_ATTEMPTS = 4;

interface User {
	login: string;
	id: number;
	/** "User", "Bot"… */
	type?: string;
}

interface Signature {
	name: string;
	id: number;
	comment_id: number;
	created_at: string;
	repoId: number;
	pullRequestNo: number;
}

interface SignaturesFile {
	signedContributors: Signature[];
}

interface PullRequest {
	number: number;
	user: User;
	commits: number;
	head: { sha: string };
}

interface Comment {
	id: number;
	body: string;
	created_at: string;
	user: User;
}

/** What the workflow's events carry, of what's used here. */
export interface ClaEvent {
	repository: { id: number; full_name: string };
	pull_request?: { number: number };
	issue?: { number: number; pull_request?: unknown };
	comment?: Comment;
}

export type Github = (method: string, path: string, body?: unknown) => Promise<{ status: number; data: unknown }>;

export interface Authors {
	/** Everybody who has to have signed, once each. */
	users: User[];
	/** Commits whose email belongs to no GitHub account, or to a bot: nobody can sign for them. */
	unsignableCommits: string[];
}

/** A comment that is only the phrase, whatever its case and with or without a final period. */
export const isSignOff = (body: string) => body.trim().replace(/\.$/, "").toLowerCase() === SIGN_OFF.toLowerCase();

const isRecheck = (body: string) => body.trim().toLowerCase() === "recheck";
/** Somebody who may think that they signed: the phrase is there, with something else. */
const isAlmostSignOff = (body: string) => body.toLowerCase().includes(SIGN_OFF.toLowerCase()) && !isSignOff(body);

async function request<T>(github: Github, method: string, path: string, body?: unknown): Promise<T> {
	const { status, data } = await github(method, path, body);
	if (status >= 400) throw new Error(`GitHub answered ${status} to ${method} ${path}`);
	return data as T;
}

async function readAll<T>(github: Github, path: string): Promise<T[]> {
	const items: T[] = [];
	for (let page = 1; ; page++) {
		const found = await request<T[]>(github, "GET", `${path}?per_page=${PAGE_SIZE}&page=${page}`);
		items.push(...found);
		if (found.length < PAGE_SIZE) return items;
	}
}

/** The author of the pull request and those of its commits. A commit's author can be made up, but not who opened it. */
async function authorsOf(github: Github, repo: string, pull: PullRequest): Promise<Authors> {
	const commits = await readAll<{ sha: string; author: Partial<User> | null }>(
		github,
		`/repos/${repo}/pulls/${pull.number}/commits`,
	);
	const users = new Map([[pull.user.id, pull.user]]);
	const unsignableCommits: string[] = [];
	for (const { sha, author } of commits) {
		const { id, login, type } = author ?? {};
		if (id !== undefined && EXEMPT_IDS.has(id)) continue;
		const canSign = id !== undefined && login !== undefined && type !== "Bot" && id !== CURSOR_AGENT_ID;
		if (canSign) users.set(id, { id, login });
		else unsignableCommits.push(sha);
	}
	return { users: [...users.values()].filter(({ id }) => !EXEMPT_IDS.has(id)), unsignableCommits };
}

async function readSignatures(github: Github, repo: string) {
	const file = await request<{ sha: string; content: string }>(
		github,
		"GET",
		`/repos/${repo}/contents/${SIGNATURES_PATH}?ref=${SIGNATURES_BRANCH}`,
	);
	const signatures = JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) as SignaturesFile;
	return { sha: file.sha, signatures };
}

/** Adds the signature to the file. Two people can sign at once: whoever comes second reads the file again. */
async function saveSignature(github: Github, repo: string, signature: Signature) {
	for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt++) {
		const { sha, signatures } = await readSignatures(github, repo);
		if (signatures.signedContributors.some(({ id }) => id === signature.id)) return;

		const updated = { ...signatures, signedContributors: [...signatures.signedContributors, signature] };
		const { status } = await github("PUT", `/repos/${repo}/contents/${SIGNATURES_PATH}`, {
			message: `chore(cla): ${signature.name} signed in #${signature.pullRequestNo}`,
			content: Buffer.from(`${JSON.stringify(updated, null, 2)}\n`).toString("base64"),
			branch: SIGNATURES_BRANCH,
			sha,
		});
		if (status < 400) return;
		if (status !== 409) throw new Error(`GitHub answered ${status} when saving the signature`);
	}
	throw new Error("The signatures changed every time while saving this one. Comment `recheck` after signing again.");
}

function askToSign(missing: User[], unsignableCommits: string[]): string {
	const lines = [
		COMMENT_MARK,
		`Thank you for your contribution. Before merging it, we need the [CLA](${DOCUMENT_URL}).`,
	];
	if (missing.length > 0) {
		const names = missing.map(({ login }) => `@${login}`).join(", ");
		lines.push(`${names}: read it and, if you agree, reply with this comment:`, `> ${SIGN_OFF}`);
	}
	if (unsignableCommits.length > 0) {
		const shas = unsignableCommits.map((sha) => sha.slice(0, 7)).join(", ");
		lines.push(
			`Nobody can sign for the author of these commits, whose email has no GitHub account or belongs to a bot: ${shas}. If it's yours, add the email to your account. If not, make yourself the author of the commits. Then comment \`recheck\`.`,
		);
	}
	return lines.join("\n\n");
}

/** Handles one event of the workflow. Returns what it left as the commit's status, or `null` if there was nothing to do. */
export async function runCla(event: ClaEvent, github: Github): Promise<"success" | "failure" | null> {
	const { comment, issue, repository } = event;
	const number = event.pull_request?.number ?? (issue?.pull_request ? issue.number : undefined);
	if (number === undefined) return null;
	if (comment && ![isSignOff, isRecheck, isAlmostSignOff].some((isFor) => isFor(comment.body))) return null;
	// The bot's own request carries the phrase.
	if (comment?.user.id === ACTIONS_BOT_ID) return null;

	const repo = repository.full_name;
	const pull = await request<PullRequest>(github, "GET", `/repos/${repo}/pulls/${number}`);
	const { users, unsignableCommits } = await authorsOf(github, repo, pull);

	// Only for themselves, and only if they wrote something here.
	if (comment && isSignOff(comment.body) && users.some(({ id }) => id === comment.user.id)) {
		await saveSignature(github, repo, {
			name: comment.user.login,
			id: comment.user.id,
			comment_id: comment.id,
			created_at: comment.created_at,
			repoId: repository.id,
			pullRequestNo: number,
		});
	}

	const { signatures } = await readSignatures(github, repo);
	const signedIds = new Set(signatures.signedContributors.map(({ id }) => id));
	const missing = users.filter(({ id }) => !signedIds.has(id));
	const isTooLong = pull.commits > MAX_COMMITS;
	const hasAllSignatures = missing.length === 0 && unsignableCommits.length === 0;
	const isSigned = hasAllSignatures && !isTooLong;

	const state = isSigned ? "success" : "failure";
	const pending = isTooLong
		? `More than ${MAX_COMMITS} commits: check it by hand`
		: "Somebody hasn't signed the CLA yet";
	await request(github, "POST", `/repos/${repo}/statuses/${pull.head.sha}`, {
		state,
		context: STATUS_CONTEXT,
		description: isSigned ? "Everybody signed the CLA" : pending,
		target_url: DOCUMENT_URL,
	});

	const comments = await readAll<Comment>(github, `/repos/${repo}/issues/${number}/comments`);
	const asked = comments.find(({ body, user }) => user.id === ACTIONS_BOT_ID && body.startsWith(COMMENT_MARK));
	const body = hasAllSignatures
		? `${COMMENT_MARK}\n\nEverybody signed the CLA.`
		: askToSign(missing, unsignableCommits);
	if (!asked && !hasAllSignatures) await request(github, "POST", `/repos/${repo}/issues/${number}/comments`, { body });
	if (asked && asked.body !== body) {
		await request(github, "PATCH", `/repos/${repo}/issues/comments/${asked.id}`, { body });
	}

	if (comment && isAlmostSignOff(comment.body) && missing.some(({ id }) => id === comment.user.id)) {
		await request(github, "POST", `/repos/${repo}/issues/${number}/comments`, {
			body: `@${comment.user.login}: that didn't count as a signature. If you agree with the [CLA](${DOCUMENT_URL}), reply with only this:\n\n${SIGN_OFF}`,
		});
	}
	return state;
}

function githubWith(token: string): Github {
	return async (method, path, body) => {
		const response = await fetch(`${API}${path}`, {
			method,
			headers: {
				Accept: "application/vnd.github+json",
				Authorization: `Bearer ${token}`,
				"X-GitHub-Api-Version": "2022-11-28",
			},
			...(body ? { body: JSON.stringify(body) } : {}),
		});
		return { status: response.status, data: await response.json().catch(() => null) };
	};
}

if (import.meta.main) {
	const { GITHUB_EVENT_PATH, GITHUB_TOKEN } = process.env;
	if (!GITHUB_EVENT_PATH || !GITHUB_TOKEN) throw new Error("It needs GITHUB_EVENT_PATH and GITHUB_TOKEN");
	const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8")) as ClaEvent;
	console.log(`CLA: ${(await runCla(event, githubWith(GITHUB_TOKEN))) ?? "nothing to do"}`);
}
