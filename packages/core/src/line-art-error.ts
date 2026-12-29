export class LineArtError extends Error {
	constructor(
		readonly code: "invalid_image" | "invalid_corners" | "no_lines" | "too_many_pieces",
		message: string,
	) {
		super(message);
		this.name = "LineArtError";
	}
}
