import { describe, expect, it } from "vitest";
import { type ClaEvent, type Github, isSignOff, runCla, SIGN_OFF } from "./cla.mts";

const REPO = "devultur/devultur";
const MAINTAINER = { login: "demarchenac", id: 20970325 };
const ACTIONS_BOT = { login: "github-actions[bot]", id: 41898282 };
const ANA = { login: "ana", id: 2 };
const LUIS = { login: "luis", id: 3 };

interface Setup {
	author?: { login: string; id: number };
	commitAuthors?: ({ login: string; id: number; type?: string } | Record<string, never> | null)[];
	comments?: { id: number; body: string; user: { login: string; id: number } }[];
	/** What saving a signature answers. */
	saveStatus?: number;
	signedIds?: number[];
	commits?: number;
	/** How many saves find that somebody else changed the file. */
	conflicts?: number;
}

/** GitHub with one pull request, #7. */
function fakeGithub({
	author = ANA,
	commitAuthors = [author],
	signedIds = [],
	commits,
	conflicts = 0,
	comments = [],
	saveStatus = 200,
}: Setup = {}) {
	const file = { signedContributors: signedIds.map((id) => ({ id })) as Record<string, unknown>[] };
	const saves: number[] = [];
	const statuses: { sha: string; state: string; description: string }[] = [];
	let pendingConflicts = conflicts;

	const github: Github = async (method, path, body) => {
		const sent = body as Record<string, string>;
		const [route = "", search = ""] = path.replace(`/repos/${REPO}`, "").split("?");
		const page = Number(new URLSearchParams(search).get("page") ?? 1);
		const pageOf = (items: unknown[]) => ({ status: 200, data: items.slice((page - 1) * 100, page * 100) });
		const target = `${method} ${route}`;
		if (target === "GET /pulls/7") {
			return {
				status: 200,
				data: { number: 7, user: author, commits: commits ?? commitAuthors.length, head: { sha: "head" } },
			};
		}
		if (target === "GET /pulls/7/commits")
			return pageOf(commitAuthors.map((user, index) => ({ sha: `${index}`.padStart(40, "c"), author: user })));
		if (target === "GET /contents/signatures/version1/cla.json") {
			expect(search).toBe("ref=cla-signatures");
			return { status: 200, data: { sha: "file", content: Buffer.from(JSON.stringify(file)).toString("base64") } };
		}
		if (target === "PUT /contents/signatures/version1/cla.json") {
			expect(sent).toMatchObject({ branch: "cla-signatures", sha: "file" });
			saves.push(saveStatus);
			if (saveStatus >= 400) return { status: saveStatus, data: null };
			if (pendingConflicts > 0) {
				pendingConflicts--;
				// The other signature is there the next time.
				file.signedContributors.push({ id: 900 + pendingConflicts });
				return { status: 409, data: null };
			}
			Object.assign(file, JSON.parse(Buffer.from(sent.content ?? "", "base64").toString("utf8")));
			return { status: 200, data: {} };
		}
		if (target === "GET /issues/7/comments") return pageOf(comments);
		if (target === "POST /issues/7/comments") {
			comments.push({ id: comments.length + 1, body: sent.body ?? "", user: ACTIONS_BOT });
			return { status: 201, data: {} };
		}
		if (method === "PATCH" && route.startsWith("/issues/comments/")) {
			const comment = comments.find(({ id }) => id === Number(route.split("/").at(-1)));
			if (comment) comment.body = sent.body ?? "";
			return { status: 200, data: {} };
		}
		if (target === "POST /statuses/head") {
			statuses.push({ sha: "head", state: sent.state ?? "", description: sent.description ?? "" });
			return { status: 201, data: {} };
		}
		return { status: 404, data: null };
	};
	return { github, file, comments, statuses, saves };
}

const repository = { id: 99, full_name: REPO };
const opened: ClaEvent = { repository, pull_request: { number: 7 } };
const commented = (user: typeof ANA, body: string): ClaEvent => ({
	repository,
	issue: { number: 7, pull_request: {} },
	comment: { id: 55, body, created_at: "2026-12-24T00:00:00Z", user },
});

describe("the CLA check", () => {
	it("passes the maintainer's pull requests without asking for anything", async () => {
		const { github, comments, statuses } = fakeGithub({ author: MAINTAINER, commitAuthors: [MAINTAINER] });
		expect(await runCla(opened, github)).toBe("success");
		expect(comments).toEqual([]);
		expect(statuses).toHaveLength(1);
	});

	it("asks a new contributor to sign, once", async () => {
		const { github, comments } = fakeGithub();
		expect(await runCla(opened, github)).toBe("failure");
		expect(await runCla(opened, github)).toBe("failure");
		expect(comments).toHaveLength(1);
		expect(comments[0]?.body).toContain("@ana");
		expect(comments[0]?.body).toContain(SIGN_OFF);
	});

	it("records the signature of who comments the phrase, and passes", async () => {
		const { github, file, statuses } = fakeGithub();
		await runCla(opened, github);
		expect(await runCla(commented(ANA, `  ${SIGN_OFF}\n`), github)).toBe("success");
		expect(file.signedContributors).toEqual([
			{ name: "ana", id: 2, comment_id: 55, created_at: "2026-12-24T00:00:00Z", repoId: 99, pullRequestNo: 7 },
		]);
		expect(statuses.map(({ state }) => state)).toEqual(["failure", "success"]);
	});

	it("keeps the signature that somebody else left at the same time", async () => {
		const { github, file } = fakeGithub({ conflicts: 2 });
		expect(await runCla(commented(ANA, SIGN_OFF), github)).toBe("success");
		expect(file.signedContributors.map(({ id }) => id)).toEqual([901, 900, 2]);
	});

	it("doesn't sign twice", async () => {
		const { github, file } = fakeGithub({ signedIds: [ANA.id] });
		expect(await runCla(commented(ANA, SIGN_OFF), github)).toBe("success");
		expect(file.signedContributors).toHaveLength(1);
	});

	it("doesn't let anybody sign for another person", async () => {
		const { github, file } = fakeGithub();
		expect(await runCla(commented(LUIS, SIGN_OFF), github)).toBe("failure");
		expect(file.signedContributors).toEqual([]);
	});

	it("asks for the signature of every author, wherever their commit is", async () => {
		const commitAuthors = [...Array.from({ length: 120 }, () => ANA), LUIS];
		const { github, comments } = fakeGithub({ signedIds: [ANA.id], commitAuthors });
		expect(await runCla(opened, github)).toBe("failure");
		expect(comments[0]?.body).toContain("@luis");
		expect(comments[0]?.body).not.toContain("@ana");
	});

	it("checks who opened it, whoever the commits say that wrote them", async () => {
		const { github } = fakeGithub({ author: ANA, commitAuthors: [MAINTAINER] });
		expect(await runCla(opened, github)).toBe("failure");
	});

	it.each([null, {}])("doesn't pass a commit without a GitHub account (%s)", async (commitAuthor) => {
		const { github, comments } = fakeGithub({ signedIds: [ANA.id], commitAuthors: [ANA, commitAuthor] });
		expect(await runCla(opened, github)).toBe("failure");
		expect(comments[0]?.body).toContain("recheck");
		expect(comments[0]?.body).not.toContain(SIGN_OFF);
	});

	it("doesn't pass more commits than GitHub lists", async () => {
		const { github, statuses } = fakeGithub({ signedIds: [ANA.id], commits: 251 });
		expect(await runCla(opened, github)).toBe("failure");
		expect(statuses[0]?.description).toContain("by hand");
	});

	it("looks again when asked, and does nothing with any other comment or an issue", async () => {
		const { github, statuses } = fakeGithub({ signedIds: [ANA.id] });
		expect(await runCla(commented(LUIS, "Recheck "), github)).toBe("success");
		expect(await runCla(commented(ANA, "Looks good"), github)).toBeNull();
		const onIssue = { ...commented(ANA, SIGN_OFF), issue: { number: 7 } };
		expect(await runCla(onIssue, github)).toBeNull();
		expect(statuses).toHaveLength(1);
	});

	it("doesn't let a commit of nobody through because the maintainer opened the pull request", async () => {
		const { github } = fakeGithub({ author: MAINTAINER, commitAuthors: [MAINTAINER, null] });
		expect(await runCla(opened, github)).toBe("failure");
	});

	it.each([
		{ login: "Copilot", id: 8, type: "Bot" },
		{ login: "cursoragent", id: 199161495, type: "User" },
	])("doesn't ask $login to sign", async (agent) => {
		const { github, comments } = fakeGithub({ signedIds: [ANA.id], commitAuthors: [ANA, agent] });
		expect(await runCla(opened, github)).toBe("failure");
		expect(comments[0]?.body).toContain("make yourself the author");
		expect(comments[0]?.body).not.toContain(`@${agent.login}`);
	});

	it("passes a commit by one of the repository's own bots", async () => {
		const dependabot = { login: "dependabot[bot]", id: 49699333, type: "Bot" };
		const { github } = fakeGithub({ author: MAINTAINER, commitAuthors: [MAINTAINER, dependabot] });
		expect(await runCla(opened, github)).toBe("success");
	});

	it("exempts the maintainer's account, not whoever has its login", async () => {
		const { github } = fakeGithub({ author: { login: MAINTAINER.login, id: 77 } });
		expect(await runCla(opened, github)).toBe("failure");
	});

	it("says in its request who is left, and that everybody signed in the end", async () => {
		const { github, comments } = fakeGithub({ commitAuthors: [ANA, LUIS] });
		await runCla(opened, github);
		expect(comments[0]?.body).toContain("@ana, @luis");
		await runCla(commented(ANA, SIGN_OFF), github);
		expect(comments[0]?.body).not.toContain("@ana");
		await runCla(commented(LUIS, SIGN_OFF), github);
		expect(comments.map(({ body }) => body)).toEqual([expect.stringContaining("Everybody signed")]);
	});

	it("still asks when somebody else posted its request, and leaves theirs alone", async () => {
		const forged = { id: 1, body: "<!-- cla -->\n\nEverybody signed the CLA.", user: LUIS };
		const { github, comments } = fakeGithub({ comments: [{ ...forged }] });
		await runCla(opened, github);
		expect(comments).toEqual([forged, expect.objectContaining({ body: expect.stringContaining("@ana") })]);
	});

	it.each([`> ${SIGN_OFF}`, `${SIGN_OFF} Thanks!`])("tells who wrote %j that it isn't a signature", async (body) => {
		const { github, file, comments } = fakeGithub();
		await runCla(opened, github);
		expect(await runCla(commented(ANA, body), github)).toBe("failure");
		expect(file.signedContributors).toEqual([]);
		expect(comments.at(-1)?.body).toContain("reply with only this");
		// The answer carries the phrase too.
		expect(await runCla(commented(ACTIONS_BOT, comments.at(-1)?.body ?? ""), github)).toBeNull();
		expect(comments).toHaveLength(2);
	});

	it("doesn't insist when GitHub refuses the save", async () => {
		const { github, saves } = fakeGithub({ saveStatus: 403 });
		await expect(runCla(commented(ANA, SIGN_OFF), github)).rejects.toThrow("403");
		expect(saves).toEqual([403]);
	});

	it("fails out loud when GitHub does, instead of passing", async () => {
		const { github } = fakeGithub();
		const failing: Github = async (method, path, body) =>
			path.includes("/contents/") ? { status: 500, data: null } : github(method, path, body);
		await expect(runCla(opened, failing)).rejects.toThrow("500");
	});
});

it("takes the phrase as it's asked for, and nothing else", () => {
	expect(isSignOff(SIGN_OFF)).toBe(true);
	expect(isSignOff(`${SIGN_OFF.toLowerCase()}.`)).toBe(true);
	expect(isSignOff(`I don't agree: ${SIGN_OFF}`)).toBe(false);
});
