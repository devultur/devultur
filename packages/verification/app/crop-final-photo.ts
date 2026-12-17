import { photo } from "./cropper";
export function markedPhoto() {
	const canvas = photo(1000, 600);
	const context = canvas.getContext("2d")!;
	// The first pixel at x=100 distinguishes capture, bubble and keyboard
	// selections without changing the red/blue boundary used to check x.
	for (const [row, color] of [
		[30, "#f0f"],
		[32, "#204060"],
		[48, "#306090"],
		[39, "#010203"],
		[60, "#040506"],
		[88, "#070809"],
		[70, "#fff"],
		[64, "#e0f"],
		[77, "#f80"],
		[44, "#0f0"],
		[45, "#ff0"],
		[58, "#0ff"],
	] as const) {
		context.fillStyle = color;
		context.fillRect(100, row, 1, 1);
	}
	context.fillStyle = "#0180ff";
	context.fillRect(234, 123, 1, 1);
	return canvas.toDataURL();
}
