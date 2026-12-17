import {
	type ComponentProps,
	createContext,
	Fragment,
	type PointerEventHandler,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ImageCropperHandle as Handle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
import { mergeProps } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";
import { ScopeChange } from "./crop-scope";

const Context = createContext("top");
function Previous(props: ComponentProps<"div">) {
	return <div {...props} />;
}
function Next({
	ref,
	wrapper,
	adjust,
	...props
}: ComponentProps<"section"> & { wrapper?: OwnerFixture; adjust?: Action }) {
	const host = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const stats = document.querySelector<HTMLElement>("[data-mounts]");
		if (stats) stats.dataset.mounts += host.current?.tagName ?? "missing";
	}, []);
	const next = (
		<section {...props} onPointerUp={adjust ?? props.onPointerUp} ref={mergeProps({ ref }, { ref: host }).ref} />
	);
	if (wrapper === "cropThemeResolvedHostFragment") return <Fragment key="slot">{next}</Fragment>;
	if (wrapper === "cropThemeResolvedHostProvider") return <Context.Provider value="new">{next}</Context.Provider>;
	return next;
}

function ConsumerMeasurement() {
	const [measurements, setMeasurements] = useState(0);
	const stable = useMemo(
		() => (
			<Context.Consumer>
				{() => (
					<span
						ref={(element) => {
							if (element) setMeasurements((previous) => Math.min(previous + 1, 4));
						}}
					/>
				)}
			</Context.Consumer>
		),
		[],
	);
	return <div data-measurements={measurements}>{stable}</div>;
}

function Section(props: ComponentProps<"section">) {
	return <section {...props} />;
}

export function rootElement(fixture: OwnerFixture, changed: boolean) {
	switch (fixture) {
		case "cropThemeResolvedHostRootTagRemove":
			return changed ? <section /> : <div />;
		case "cropThemeResolvedHostRootKeyReplace":
			return <div key={String(changed)} />;
		case "cropThemeResolvedHostRootComponentKeyAdd":
			return <Previous key={String(changed)} />;
		case "cropThemeResolvedHostRootToComponentReplace":
			return changed ? <Section /> : <div />;
		case "cropThemeResolvedHostRootToNativeRemove":
			return changed ? <div /> : <Section />;
		case "cropThemeResolvedHostRootComponentReplace":
			return changed ? <Section /> : <Previous />;
		default:
			return fixture === "cropCaptureSwap" && changed ? <section /> : <div />;
	}
}
type Action = PointerEventHandler<HTMLElement>;
export function HostChange({
	fixture,
	changed,
	bubble,
	stale,
}: {
	fixture: OwnerFixture;
	changed: boolean;
	bubble: Action;
	stale: Action;
}) {
	if (fixture.startsWith("cropThemeResolvedHostScope"))
		return <ScopeChange fixture={fixture} changed={changed} bubble={bubble} stale={stale} />;
	if (fixture.startsWith("cropThemeResolvedHostRoot")) {
		const initial = fixture.endsWith("Add") ? undefined : stale;
		const current = fixture.endsWith("Remove") ? undefined : bubble;
		return <Handle position="n" onPointerUp={changed ? current : initial} />;
	}
	if (fixture === "cropThemeResolvedHostMeasure")
		return (
			<>
				<ConsumerMeasurement />
				<Handle position="n" onPointerUp={bubble} />
			</>
		);
	const adjust: Action = (event) => {
		const stats = document.querySelector<HTMLElement>("[data-mounts]");
		if (stats) stats.dataset.count = String(document.querySelectorAll('[data-slot="image-cropper-handle"]').length);
		bubble(event);
	};
	const edge = <Handle position="n" onPointerUp={changed ? adjust : stale} />;
	const template = changed ? <Next /> : <Previous />;
	function control() {
		if (fixture === "cropThemeResolvedHostSelection")
			return <ImageCropperSelection render={template}>{edge}</ImageCropperSelection>;
		if (fixture === "cropThemeResolvedHostViewport")
			return (
				<ImageCropperViewport render={template}>
					<ImageCropperImage alt="Photo" />
					{edge}
				</ImageCropperViewport>
			);
		return (
			<Handle
				position="n"
				render={changed ? <Next wrapper={fixture} adjust={adjust} /> : <Previous onPointerUp={stale} />}
			/>
		);
	}
	return <div data-mounts="">{control()}</div>;
}
