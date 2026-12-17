// @vitest-environment jsdom
import {
	Component,
	type ComponentProps,
	createContext,
	createRef,
	Fragment,
	forwardRef,
	lazy,
	memo,
	type ReactElement,
	type Ref,
	Suspense,
	useLayoutEffect,
} from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { mergeProps } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRelease, phases, Theme, Themed } from "./crop-test-owners";
import { ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

function Div(props: ComponentProps<"div">) {
	return <div {...props} />;
}

type EdgeProps = ComponentProps<"div"> & { adjust?: () => void };
function Adjust({ adjust, onPointerUp, ...props }: EdgeProps) {
	return (
		<div
			{...props}
			onPointerUp={(event) => {
				adjust?.();
				onPointerUp?.(event);
			}}
		/>
	);
}
function Default({ adjust, onPointerUp = adjust, ...props }: EdgeProps) {
	return <div {...props} onPointerUp={onPointerUp} />;
}
const MemoDiv = memo(Div);
const RefDiv = forwardRef<HTMLDivElement, ComponentProps<"div">>((props, ref) => <div {...props} ref={ref} />);
const ThemeValue = createContext("top");

class EdgeLayout extends Component<{ changed: boolean }> {
	render() {
		return <Themed position="n" render={this.props.changed ? <section /> : <div />} />;
	}
}
const MemoLayout = memo(EdgeLayout);
const LazyLayout = lazy(async () => ({ default: EdgeLayout }));
const LazyFilter = lazy(async () => ({
	default: ({ children }: { children: ReactElement }) => (children.type === SdkHandle ? children : null),
}));
const combinations = [
	"class",
	"memo-class",
	"lazy",
	"lazy-filter",
	"consumer",
	"key",
	"memo-key",
	"ref-key",
	"to-default",
	"from-default",
	"composed",
] as const;
it.each(
	combinations.flatMap((mode) => phases.map((phase) => ({ mode, phase }))),
)("keeps the current handler for $mode during $phase", async ({ mode, phase }) => {
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			switch (mode) {
				case "class":
					return <EdgeLayout changed={changed} />;
				case "memo-class":
					return <MemoLayout changed={changed} />;
				case "lazy":
					return (
						<Suspense fallback={null}>
							<LazyLayout changed={changed} />
						</Suspense>
					);
				case "lazy-filter":
					return (
						<Suspense fallback={null}>
							<Theme>
								<LazyFilter>
									<SdkHandle position="n" render={changed ? <section /> : <div />} />
								</LazyFilter>
							</Theme>
						</Suspense>
					);
				case "consumer":
					return (
						<ThemeValue.Consumer>
							{() => <Themed position="n" onPointerUp={changed ? bubble : stale} />}
						</ThemeValue.Consumer>
					);
				case "key":
				case "memo-key":
				case "ref-key": {
					const Host = mode === "key" ? Div : mode === "memo-key" ? MemoDiv : RefDiv;
					return (
						<Themed position="n" render={<Host key={changed ? "b" : "a"} onPointerUp={changed ? bubble : stale} />} />
					);
				}
				case "from-default":
					return <Themed position="n" render={changed ? <div /> : <Default adjust={stale} />} />;
				case "to-default":
					return <Themed position="n" render={changed ? <Default adjust={bubble} /> : <div />} />;
				case "composed":
					return <Themed position="n" render={changed ? <Adjust adjust={bubble} /> : <Default adjust={stale} />} />;
			}
		},
		["class", "memo-class", "lazy", "lazy-filter", "from-default"].includes(mode) ? "parent" : "handle",
	);
});

const hosts = ["function", "forwardRef", "class", "fragment", "provider"] as const;
const layouts = ["viewport", "selection", "handle"] as const;
const variants = layouts.flatMap((slot) => hosts.flatMap((host) => phases.map((phase) => ({ slot, host, phase }))));
it.each(variants)("mounts one $host replacement in $slot at $phase", async ({ slot, host, phase }) => {
	const mounted: (string | undefined)[] = [];
	const node = createRef<HTMLElement>();
	const record = () => {
		mounted.push(node.current?.tagName);
	};
	const counts: number[] = [];
	function Box({ ref, adjust, ...props }: ComponentProps<"section"> & { adjust?: () => void }) {
		useLayoutEffect(record, []);
		const section = (
			<section {...props} onPointerUp={adjust ?? props.onPointerUp} ref={mergeProps({ ref: node }, { ref }).ref} />
		);
		if (host === "fragment") return <Fragment>{section}</Fragment>;
		if (host === "provider") return <ThemeValue.Provider value="new">{section}</ThemeValue.Provider>;
		return section;
	}
	class ClassBox extends Component<ComponentProps<"section"> & { innerRef: Ref<HTMLElement> | undefined }> {
		componentDidMount() {
			record();
		}
		render() {
			const { innerRef, ...props } = this.props;
			return <section {...props} ref={mergeProps({ ref: node }, { ref: innerRef }).ref} />;
		}
	}
	const ClassPanel = forwardRef<HTMLElement, ComponentProps<"section">>((props, ref) => (
		<ClassBox {...props} innerRef={ref} />
	));
	const Forward = forwardRef<HTMLElement, ComponentProps<"section">>((props, ref) => <Box {...props} ref={ref} />);
	const Host = host === "class" ? ClassPanel : host === "forwardRef" ? Forward : Box;
	const Panel = (props: ComponentProps<"div">) => <div {...props} />;
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			function update() {
				counts.push(document.querySelectorAll('[data-slot="image-cropper-handle"]').length);
				bubble();
			}
			const edge = <SdkHandle position="n" onPointerUp={changed ? update : stale} />;
			const template = changed ? <Host /> : <Panel />;
			if (slot === "handle" && (host === "fragment" || host === "provider"))
				return <Themed position="n" render={changed ? <Box adjust={update} /> : <Panel onPointerUp={stale} />} />;
			if (slot === "handle")
				return <Themed position="n" render={changed ? <Host onPointerUp={update} /> : <Panel onPointerUp={stale} />} />;
			const Wrapper = slot === "viewport" ? ImageCropperViewport : ImageCropperSelection;
			return (
				<Theme>
					<Wrapper render={template}>{edge}</Wrapper>
				</Theme>
			);
		},
		"handle",
		true,
	);
	expect(counts).toEqual([1]);
	expect(mounted).toEqual(["SECTION"]);
});

function Panel(props: ComponentProps<"section">) {
	return <section {...props} />;
}
const roots = {
	tag: (changed: boolean) => (changed ? <section /> : <div />),
	key: (changed: boolean) => <div key={String(changed)} />,
	component: (changed: boolean) => (changed ? <Panel /> : <Div />),
	toComponent: (changed: boolean) => (changed ? <Panel /> : <div />),
	toNative: (changed: boolean) => (changed ? <div /> : <Panel />),
	componentKey: (changed: boolean) => <Div key={String(changed)} />,
};
const ancestors = [...(Object.keys(roots) as (keyof typeof roots)[]), "selection", "viewport"] as const;
it.each(
	ancestors.flatMap((ancestor) =>
		phases.flatMap((phase) => ["add", "replace", "remove"].map((edit) => ({ ancestor, phase, edit }))),
	),
)("applies $edit on the child under $ancestor at $phase", async ({ ancestor, phase, edit }) => {
	const root = ancestor === "selection" || ancestor === "viewport" ? undefined : roots[ancestor];
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const initial = edit === "add" ? undefined : stale;
			const next = edit === "remove" ? undefined : bubble;
			const edge = <SdkHandle position="n" onPointerUp={changed ? next : initial} />;
			if (root) return <Theme>{edge}</Theme>;
			const Ancestor = ancestor === "selection" ? ImageCropperSelection : ImageCropperViewport;
			return (
				<Theme>
					<Ancestor render={roots.component(changed)}>{edge}</Ancestor>
				</Theme>
			);
		},
		edit === "remove" ? "parent" : "handle",
		false,
		root,
	);
});
