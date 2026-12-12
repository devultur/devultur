import type React from "react";

export function preventArrowDefault(event: React.KeyboardEvent) {
	if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(event.key)) {
		event.preventDefault();
	}
}
