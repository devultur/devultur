// The `res` claim: which files of a storage prefix a token opens. It's a path prefix without the visibility segment
// (`video/<id>/`), or one exact path when it ends in `$` (`asset/a.zip$`), a character no media key can have. A Worker
// from before the exact form reads it as a prefix that no key has, so there it opens nothing instead of a neighbour.
import { isWithinPathPrefix, MediaType, relativeMediaPath, visibilityFromKey } from "@devultur/core";

const EXACT_END = "$";
const GENERATED_KINDS: ReadonlySet<string> = new Set(Object.values(MediaType));

const isExact = (resource: string) => resource.endsWith(EXACT_END);

/** The path of a `res` claim: `video/<id>/` for a folder, `asset/a.zip` for one exact file. Pure. */
export function resourcePath(resource: string): string {
	return isExact(resource) ? resource.slice(0, -EXACT_END.length) : resource;
}

/**
 * The `res` claim that binds a token to one private media. A generated key (`private/{kind}/{id}/…`) gives that id's
 * folder, where everything made from it lives; any other key, an asset's included, gives exactly that path. `null` =
 * not the key of a private media. A public one is refused because the claim has no visibility: bound to
 * `public/asset/a.zip`, the token would open `private/asset/a.zip`. Pure.
 */
export function mediaResource(key: unknown): string | null {
	if (typeof key !== "string" || visibilityFromKey(key) !== "private") return null;
	const path = relativeMediaPath(key);
	if (path === null || path.endsWith("/")) return null;
	const [kind = "", id, file] = path.split("/");
	if (!GENERATED_KINDS.has(kind)) return `${path}${EXACT_END}`;
	return id && file ? `${kind}/${id}/` : null;
}

/**
 * Does a `res` claim open this path? For a plugin that reads the claim itself: `relativePath` has no visibility segment
 * (`relativeMediaPath(key)` from `@devultur/core`, whose `null` nothing opens). Pure.
 */
export function resourceCovers(resource: string, relativePath: string): boolean {
	return isExact(resource) ? relativePath === resourcePath(resource) : isWithinPathPrefix(relativePath, resource);
}

/**
 * The narrower of the `res` a request asks for and the one a plugin claimed, whichever it is. `null` = neither is
 * inside the other (or the claim isn't a string, which opens nothing). An exact claim only ever answers itself: one that
 * names a folder (`video/<id>/$`) opens nothing, and the folder would widen it. Pure.
 */
export function narrowerResource(requested: string, claimed: unknown): string | null {
	if (claimed === undefined) return requested;
	if (typeof claimed !== "string") return null;
	if (!isExact(claimed) && resourceCovers(claimed, resourcePath(requested))) return requested;
	return resourceCovers(requested, resourcePath(claimed)) ? claimed : null;
}
