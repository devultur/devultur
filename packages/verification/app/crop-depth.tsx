import {
	type ComponentProps,
	cloneElement,
	Fragment,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import type { ImageCropperProps } from "@devultur/react";
import type { OwnerFixture } from "../fixtures";

type Action = PointerEventHandler<HTMLElement>;
type Child = ReactElement<{ onPointerUp?: Action }>;
function Shell({ children, fixture, action }: { children: Child; fixture: OwnerFixture; action: Action }) {
	if (fixture.includes("Nested"))
		return (
			<section onPointerUp={action}>
				<aside>{children}</aside>
			</section>
		);
	if (fixture.includes("Group"))
		return (
			<section onPointerUp={action}>
				<Fragment key="new">{children}</Fragment>
			</section>
		);
	if (fixture.includes("Own")) return <aside onPointerUp={action}>{children}</aside>;
	if (fixture.includes("Clone")) return cloneElement(children, { onPointerUp: action });
	return cloneElement(children, {
		onPointerUp: (event) => {
			children.props.onPointerUp?.(event);
			action(event);
		},
	});
}
function Plain({ children }: { children: ReactNode }) {
	return <section>{children}</section>;
}

export function Depth({
	fixture,
	changed,
	bubble,
	stale,
	...props
}: ComponentProps<"section"> & { fixture: OwnerFixture; changed: boolean; bubble: Action; stale: Action }) {
	if (fixture.includes("Retire")) {
		const child = <section {...props} onPointerUp={changed ? bubble : undefined} />;
		if (!changed)
			return (
				<Shell fixture={fixture} action={stale}>
					{child}
				</Shell>
			);
		return fixture.includes("Swap") ? <Plain>{child}</Plain> : child;
	}
	const control = <section {...props} />;
	if (fixture.includes("Adopt")) {
		return changed ? (
			<Shell fixture={fixture} action={bubble}>
				{control}
			</Shell>
		) : (
			<Plain>{control}</Plain>
		);
	}
	const deeper = fixture.includes("Drop") ? !changed : changed;
	function nested() {
		if (!deeper) return control;
		if (fixture.includes("Group")) return <Fragment key="group">{control}</Fragment>;
		if (fixture.includes("Same")) return <div onPointerUp={stale}>{control}</div>;
		return <aside>{control}</aside>;
	}
	const outer = (
		<div key={fixture.includes("Same") ? undefined : "outer"} onPointerUp={changed ? bubble : stale}>
			{nested()}
		</div>
	);
	if (!fixture.includes("Reorder")) return outer;
	const sibling = <div key="decoration" onPointerUp={stale} />;
	return changed ? (
		<>
			{sibling}
			{outer}
		</>
	) : (
		<>
			{outer}
			{sibling}
		</>
	);
}

type SetCrop = (crop: { x: number; y: number; width: number; height: number }) => void;
export function ownerChange(fixture: OwnerFixture, setCrop: SetCrop): NonNullable<ImageCropperProps["onCropChange"]> {
	if (fixture === "cropDelayedResize") {
		return (next, details) => {
			if (details.reason === "drag") {
				// Model an owner whose preview takes longer than the usual two frames.
				let frames = 5;
				function applyPreview() {
					if (--frames > 0) return requestAnimationFrame(applyPreview);
					setCrop(next);
				}
				requestAnimationFrame(applyPreview);
				return;
			}
			if (details.reason === "step-key") window.cropEvents.push(`before-key:${window.cropper.getCrop()?.y}`);
			setCrop(next);
		};
	}
	if (fixture === "cropCancelledStep")
		return (next, details) => (details.reason === "step-key" ? details.cancel() : setCrop(next));
	if (fixture.startsWith("cropGrid"))
		return (next, details) => {
			if (details.reason !== "drag") return setCrop(next);
			const y = fixture.endsWith("Return") && next.y === 60 ? 64 : Math.floor(next.y / 10) * 10;
			if (fixture.endsWith("Repeat") && window.cropper.getCrop()?.y === y) return;
			setCrop({ ...next, y, height: fixture.startsWith("cropGridFrame") ? next.height : 540 - y });
		};
	if (fixture !== "cropAcceptedStep" && fixture !== "cropAcceptedDrag") return setCrop;
	return (next, details) => {
		const accepted = { ...next, y: 44, height: 496 };
		if (fixture === "cropAcceptedStep" && details.reason === "step-key") flushSync(() => setCrop(accepted));
		else if (fixture === "cropAcceptedDrag" && details.reason === "drag") setCrop(accepted);
		else setCrop(next);
	};
}
