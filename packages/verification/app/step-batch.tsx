import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
	createImageCropperController,
	ImageCropper,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
import { photo } from "./step-order";

const cases = ["zoom", "flush", "ignore", "first", "sibling"] as const;
const initial = { x: 100, y: 60, width: 800, height: 480 };

function Follow({
	ready,
	controller,
}: {
	ready: boolean;
	controller: ReturnType<typeof createImageCropperController>;
}) {
	useLayoutEffect(() => {
		if (ready) controller.flip();
	}, [controller, ready]);
	return null;
}
function Batch({ kind, source }: { kind: (typeof cases)[number]; source: string }) {
	const [controller] = useState(createImageCropperController);
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
	const [saves, setSaves] = useState<string[]>([]);
	function apply() {
		if (kind === "ignore") {
			controller.flip();
			controller.flip();
			return;
		}
		controller.setCrop({ ...initial, width: 480 });
		if (kind === "zoom") controller.setZoom(3);
		else if (kind !== "sibling") controller.flip("horizontal", { reason: "flip-press" });
	}
	return (
		<section>
			<Follow controller={controller} ready={kind === "sibling" && crop?.width === 480} />
			<ImageCropper
				mode="box"
				src={source}
				controller={controller}
				crop={crop}
				maxZoom={3}
				onCropChange={(next) => {
					if (kind === "ignore") return setCrop({ ...initial });
					if (kind === "first" && next.flipX) return;
					if (kind === "flush" && next.flipX) return flushSync(() => setCrop(next));
					setCrop(next);
				}}
				onCropCommit={(next, details) =>
					setSaves((prior) => [
						...prior,
						[details.reason, next.x, next.y, next.width, next.height, next.flipX].join(":"),
					])
				}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt={kind} />
				</ImageCropperViewport>
			</ImageCropper>
			<button type="button" onClick={apply}>
				{kind}
			</button>
			<output data-batch={kind} data-crop={[crop?.x, crop?.y, crop?.width, crop?.height, !!crop?.flipX].join(":")}>
				{saves.join()}
			</output>
		</section>
	);
}
export function StepBatch() {
	const [source] = useState(photo);
	return cases.map((kind) => <Batch key={kind} source={source} kind={kind} />);
}
