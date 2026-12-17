// @vitest-environment jsdom
import { cloneElement, type ReactElement } from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRelease, phases, Theme } from "./crop-test-owners";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});
type Handle = ReactElement<{ onPointerUp?: (event: React.PointerEvent) => void; position?: string }>;
function CloneGroup({ children, adjust }: { children: Handle[]; adjust: () => void }) {
	return <div>{children.map((child) => cloneElement(child, { key: child.props.position, onPointerUp: adjust }))}</div>;
}
function Shell({ children }: { children: ReactElement }) {
	return <aside>{children}</aside>;
}
it.each(
	["new", "drop", "move", "nested", "nested-replace"].flatMap((shape) =>
		[false, true].flatMap((keyed) => phases.map((phase) => ({ shape, phase, keyed }))),
	),
)("regroup $shape $phase keyed=$keyed", async ({ shape, phase, keyed }) => {
	await checkRelease(phase, (changed, bubble, stale) => {
		const top = <SdkHandle key={keyed ? "n" : undefined} position="n" />;
		const west = <SdkHandle key={keyed ? "w" : undefined} position="w" />;
		const south = <SdkHandle position="s" />;
		if (shape === "new")
			return (
				<Theme>
					{changed ? (
						<div onPointerUp={bubble}>
							{top}
							{west}
						</div>
					) : (
						top
					)}
				</Theme>
			);
		if (shape === "drop")
			return (
				<Theme>
					{!changed ? (
						<div onPointerUp={stale}>
							{top}
							{west}
						</div>
					) : (
						cloneElement(top, { onPointerUp: bubble })
					)}
				</Theme>
			);
		if (shape === "move")
			return (
				<Theme>
					<div key={keyed ? "left" : undefined} onPointerUp={stale}>
						{!changed && top}
						{west}
						<SdkHandle position="e" />
					</div>
					<div key={keyed ? "right" : undefined} onPointerUp={bubble}>
						{south}
						{changed && top}
						<SdkHandle position="ne" />
					</div>
				</Theme>
			);
		const group = (
			<Shell>
				<CloneGroup adjust={changed ? bubble : stale}>
					{top}
					{west}
				</CloneGroup>
			</Shell>
		);
		return (
			<Theme>
				{south}
				{changed || shape === "nested-replace" ? (
					group
				) : (
					<>
						{top}
						{west}
					</>
				)}
			</Theme>
		);
	});
});
it.each(
	["plain", "clone", "stop", "containers"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("delivers $shape outside nested group in $phase", async ({ phase, shape }) => {
	let inner = 0;
	function Outer({ children, adjust }: { children: ReactElement; adjust: () => void }) {
		return <article onPointerUp={adjust}>{children}</article>;
	}
	function Inner({ children, adjust }: { children: Handle[]; adjust: (event: React.PointerEvent) => void }) {
		return (
			<section>
				{children.map((child) =>
					shape === "containers" ? (
						<div key={child.props.position}>{child}</div>
					) : shape === "plain" ? (
						child
					) : (
						cloneElement(child, { onPointerUp: adjust })
					),
				)}
			</section>
		);
	}
	await checkRelease(phase, (changed, bubble, stale) => {
		const top = <SdkHandle key="n" position="n" />;
		const west = <SdkHandle key="w" position="w" />;
		function onInner(event: React.PointerEvent) {
			inner++;
			if (shape === "stop") {
				event.stopPropagation();
				bubble();
			}
		}
		return (
			<Theme>
				<SdkHandle position="s" />
				{changed ? (
					<Outer adjust={shape === "stop" ? stale : bubble}>
						<Inner adjust={onInner}>
							{top}
							{west}
						</Inner>
					</Outer>
				) : (
					<>
						{top}
						{west}
					</>
				)}
			</Theme>
		);
	});
	expect(inner).toBe(shape === "clone" || shape === "stop" ? 1 : 0);
});
it.each(
	["single", "nested", "beside"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("new native edge container $shape $phase", async ({ shape, phase }) => {
	function Outside({ children, adjust }: { children: ReactElement; adjust: () => void }) {
		return <article onPointerUp={adjust}>{children}</article>;
	}
	await checkRelease(phase, (changed, bubble) => {
		const top = <SdkHandle key="top" position="n" />;
		const west = <SdkHandle position="w" />;
		const body =
			shape === "nested" ? (
				<Outside adjust={bubble}>
					<Shell>
						<div>
							{top}
							{west}
						</div>
					</Shell>
				</Outside>
			) : (
				<div>
					<aside onPointerUp={bubble}>{top}</aside>
					{west}
				</div>
			);
		if (shape === "beside")
			return (
				<Theme>
					<SdkHandle position="s" />
					{changed ? body : top}
				</Theme>
			);
		return <Theme>{changed ? body : top}</Theme>;
	});
});
it.each(
	["article", "member", "subgroup", "stop"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("preserves path through $shape in $phase", async ({ shape, phase }) => {
	const order: string[] = [];
	function Wrapper({ children, adjust }: { children: React.ReactNode; adjust: (event: React.PointerEvent) => void }) {
		return <aside onPointerUp={adjust}>{children}</aside>;
	}
	await checkRelease(phase, (changed, bubble, stale) => {
		const north = (
			<SdkHandle
				position="n"
				key="n"
				onPointerUp={changed && (shape === "member" || shape === "stop") ? () => order.push("north") : undefined}
			/>
		);
		const west = <SdkHandle position="w" key="w" onPointerUp={stale} />;
		const south = <SdkHandle position="s" key="s" onPointerUp={stale} />;
		function group() {
			order.push("group");
			bubble();
		}
		function member(event: React.PointerEvent) {
			order.push("member");
			if (shape === "stop") {
				event.stopPropagation();
				bubble();
			}
		}
		if (shape === "subgroup")
			return (
				<Theme>
					{changed ? (
						<Wrapper adjust={group}>
							<div>
								{north}
								{west}
							</div>
							{south}
						</Wrapper>
					) : (
						<>
							{north}
							{west}
							{south}
						</>
					)}
				</Theme>
			);
		const body =
			shape === "article" ? (
				<article>
					<CloneGroup adjust={group}>
						{north}
						{west}
					</CloneGroup>
				</article>
			) : (
				<article onPointerUp={group}>
					<Wrapper adjust={member}>{north}</Wrapper>
					{west}
				</article>
			);
		return (
			<Theme>
				{south}
				{changed ? (
					body
				) : (
					<>
						{north}
						{west}
					</>
				)}
			</Theme>
		);
	});
	expect(order).toEqual(
		shape === "member" ? ["north", "member", "group"] : shape === "stop" ? ["north", "member"] : ["group"],
	);
});
it.each(
	["native", "custom", "stop"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("custom renderer and $shape group $phase", async ({ shape, phase }) => {
	const order: string[] = [];
	function Group({ children, listener }: { children: React.ReactNode; listener: () => void }) {
		return <section onPointerUp={listener}>{children}</section>;
	}
	await checkRelease(phase, (changed, bubble, stale) => {
		const north = (
			<SdkHandle
				key="n"
				position="n"
				render={(props) => (
					<div
						{...props}
						onPointerUp={(event) => {
							order.push("edge");
							if (shape === "stop") {
								event.stopPropagation();
								bubble();
							}
						}}
					/>
				)}
			/>
		);
		const west = <SdkHandle key="w" position="w" onPointerUp={stale} />;
		const listener = () => {
			order.push("group");
			bubble();
		};
		const shared =
			shape === "native" ? (
				<div onPointerUp={listener}>
					{north}
					{west}
				</div>
			) : (
				<Group listener={listener}>
					{north}
					{west}
				</Group>
			);
		return (
			<Theme>
				{changed ? (
					shared
				) : (
					<>
						{north}
						{west}
					</>
				)}
			</Theme>
		);
	});
	expect(order).toEqual(shape === "stop" ? ["edge"] : ["edge", "group"]);
});
