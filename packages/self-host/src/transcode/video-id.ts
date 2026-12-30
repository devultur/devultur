/** The characters that a transcode accepts in the id of its media. */
export const TRANSCODE_ID = "[A-Za-z0-9._-]+";

const ONLY_ITS_CHARACTERS = new RegExp(`^${TRANSCODE_ID}$`);

/** The id goes into the runner's `sh` script, inside double quotes: one like `$(…)` would run there, with the runner's secrets. */
export function isTranscodeId(id: string): boolean {
	return ONLY_ITS_CHARACTERS.test(id) && id !== "." && id !== "..";
}
