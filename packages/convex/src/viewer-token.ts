import React from "react";
import { DEFAULT_TOKEN_EXPIRY_SECONDS } from "@devultur/core";
import { convexToJson, type JSONValue, type Value } from "convex/values";

/** What a viewer token action returns: the token with its lifetime, or the bare token (default lifetime). */
export type ViewerTokenResult = { token: string; expiresIn: number } | string;

/** Extra arguments sent with `sessionSecret` to the viewer token action. */
export type ViewerTokenArgs = Record<string, Value>;

/**
 * Where the viewer token for the current `tokenArgs` stands: not requested yet, being issued (no token yet), held, or
 * failed (the action threw or returned no token). A renewal in flight, or one that failed, keeps `"ready"`.
 */
export type TokenStatus = "idle" | "loading" | "ready" | "error";

export type IssueViewerToken = (
	args: ViewerTokenArgs & { sessionSecret: string },
) => Promise<ViewerTokenResult | null | undefined>;

interface UseViewerTokenOptions {
	issueViewerToken: IssueViewerToken;
	/**
	 * The action's name (`admin:issueToken`): another action's token isn't this one's. The function itself can't tell, a
	 * mocked `useAction` gives a new one on every render.
	 */
	actionName?: string;
	sessionSecret: string;
	tokenArgs?: ViewerTokenArgs;
	/** `true` → nothing is issued until `requestToken()` is called (a private media needs it). Default `false`. */
	isLazy?: boolean;
}

/**
 * What a token is asked for. A change makes a new one, compared by identity: back at earlier arguments, nothing issued
 * for them before still counts.
 */
interface TokenRequest {
	key: string;
	args: ViewerTokenArgs & { sessionSecret: string };
}

interface IssuedToken {
	token: string;
	request: TokenRequest;
	/** When to ask for the next one (epoch ms). */
	renewAt: number;
}

interface Issuance {
	request: TokenRequest;
	promise: Promise<string | null>;
}

/** The last issuance for a request that hasn't produced a token: in flight, or failed. */
type Attempt = { request: TokenRequest } & ({ status: "loading" } | { status: "error"; error: Error });

const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const MIN_REFRESH_MS = 60_000;
const DEFAULT_TTL_MS = DEFAULT_TOKEN_EXPIRY_SECONDS * 1000;

function extractTokenResult(result: ViewerTokenResult | null | undefined) {
	const tokenValue = typeof result === "string" ? result : result?.token;
	if (typeof tokenValue !== "string" || tokenValue === "") {
		throw new Error("The viewer token action returned no token");
	}
	const expiresIn = typeof result === "object" ? result?.expiresIn : undefined;
	const ttlMs = typeof expiresIn === "number" ? expiresIn * 1000 : DEFAULT_TTL_MS;
	return { tokenValue, ttlMs };
}

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

function sortKeys(json: JSONValue): JSONValue {
	if (Array.isArray(json)) return json.map(sortKeys);
	if (json === null || typeof json !== "object") return json;
	return Object.fromEntries(
		Object.keys(json)
			.sort()
			.map((name) => [name, sortKeys(json[name])]),
	);
}

/** Stable JSON of the token args: the same values in any key order give the same key. */
export function tokenArgsKey(tokenArgs: ViewerTokenArgs | undefined): string {
	return JSON.stringify(sortKeys(convexToJson(tokenArgs ?? {})));
}

/** The current request: the same object until the action, the secret or the arguments' values change. */
function useTokenRequest(options: Pick<UseViewerTokenOptions, "actionName" | "sessionSecret" | "tokenArgs">) {
	const { actionName = "", sessionSecret, tokenArgs } = options;
	const key = JSON.stringify([actionName, sessionSecret, tokenArgsKey(tokenArgs)]);
	const [request, setRequest] = React.useState<TokenRequest>(() => ({ key, args: { ...tokenArgs, sessionSecret } }));
	// During the render, not in an effect: React renders again before any child sees the previous request's token.
	if (request.key !== key) setRequest({ key, args: { ...tokenArgs, sessionSecret } });
	return request;
}

/**
 * Issues the viewer token for the current `tokenArgs`, renews it before it expires, and re-issues it on demand
 * (single-flight). When `tokenArgs` (or the action, or the secret) change, the current token and its renewal are dropped
 * and a new one is issued, also on the way back to earlier arguments; a response for a request that is no longer current
 * is ignored. A failed issuance isn't retried on its own: `retryToken` does. Lazy, the first issuance waits for
 * `requestToken()`; once requested, the token is kept and renewed like an eager one, whatever the arguments become.
 */
export function useViewerToken(options: UseViewerTokenOptions) {
	const { issueViewerToken, isLazy = false } = options;
	const request = useTokenRequest(options);
	const [issued, setIssued] = React.useState<IssuedToken | null>(null);
	const [attempt, setAttempt] = React.useState<Attempt | null>(null);
	const [isRequested, setIsRequested] = React.useState(!isLazy);
	const token = issued?.request === request ? issued.token : null;
	const currentAttempt = attempt?.request === request ? attempt : null;
	const latestRef = React.useRef({ request, issueViewerToken });
	const inFlightRef = React.useRef<Issuance | null>(null);

	// An insertion effect, so it's up to date when a child's own effect asks for a token, a layout effect included.
	React.useInsertionEffect(() => {
		latestRef.current = { request, issueViewerToken };
	}, [request, issueViewerToken]);

	const isCurrent = React.useCallback(() => latestRef.current.request === request, [request]);

	const issue = React.useCallback(async (): Promise<string | null> => {
		const result = await latestRef.current.issueViewerToken(request.args);
		if (!isCurrent()) return null;
		const { tokenValue, ttlMs } = extractTokenResult(result);
		const renewAt = Date.now() + Math.max(ttlMs - REFRESH_BUFFER_MS, MIN_REFRESH_MS);
		setIssued({ token: tokenValue, request, renewAt });
		setAttempt(null);
		return tokenValue;
	}, [request, isCurrent]);

	// The renewal belongs to the token held: it goes with it, on a change of request or when the provider unmounts.
	React.useEffect(() => {
		if (issued?.request !== request) return;
		const renew = () => {
			issue().catch((error: unknown) => console.warn("Devultur: could not renew the viewer token", error));
		};
		const timer = setTimeout(renew, issued.renewAt - Date.now());
		return () => clearTimeout(timer);
	}, [issued, request, issue]);

	// Single-flight per request: concurrent calls share one issuance. A callback kept from an earlier request issues
	// nothing: its token would open what is no longer asked for, and its attempt would hide the current one's.
	const issueOnce = React.useCallback((): Promise<string | null> => {
		if (!isCurrent()) return Promise.resolve(null);
		const inFlight = inFlightRef.current;
		if (inFlight?.request === request) return inFlight.promise;
		setAttempt({ request, status: "loading" });
		const promise = issue().catch((error: unknown) => {
			if (isCurrent()) setAttempt({ request, status: "error", error: asError(error) });
			throw error;
		});
		const settle = () => {
			if (inFlightRef.current?.promise === promise) inFlightRef.current = null;
		};
		promise.then(settle, settle);
		inFlightRef.current = { request, promise };
		return promise;
	}, [issue, request, isCurrent]);

	// The first issuance per request. After a failure it waits for `retryToken`, so a broken action isn't hammered.
	const hasAttempt = currentAttempt !== null;
	React.useEffect(() => {
		if (!isRequested || token || hasAttempt) return;
		issueOnce().catch(() => {});
	}, [isRequested, token, hasAttempt, issueOnce]);

	// Stable, and a no-op once requested: a render may call it for every private media it shows.
	const requestToken = React.useCallback(() => setIsRequested(true), []);

	// Called when the delivery refused the token (`session_mismatch`): when no new one comes, the old one is useless.
	const reissueToken = React.useCallback(
		(): Promise<string | null> =>
			issueOnce().catch(() => {
				setIssued((current) => (current?.request === request ? null : current));
				return null;
			}),
		[issueOnce, request],
	);

	const retryToken = React.useCallback((): Promise<string | null> => {
		setIsRequested(true);
		return issueOnce().catch(() => null);
	}, [issueOnce]);

	const tokenStatus: TokenStatus = token ? "ready" : (currentAttempt?.status ?? "idle");
	const tokenError = !token && currentAttempt?.status === "error" ? currentAttempt.error : null;

	return { token, tokenStatus, tokenError, reissueToken, retryToken, requestToken };
}
