// Credentials (a viewer token, a session secret) only go where the source lives: a URL on another origin, picked by a
// playlist, a caption track or a storyboard, never sees them.

/** Whether `url` is on the same origin as `reference`, both resolved against the page. */
export function isSameOrigin(url: string, reference: string): boolean {
	try {
		return new URL(url, location.href).origin === new URL(reference, location.href).origin;
	} catch {
		return false;
	}
}
