// @vitest-environment jsdom
import {
	Component,
	type ComponentProps,
	createContext,
	forwardRef,
	lazy,
	memo,
	type ReactElement,
	Suspense,
} from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, it, vi } from "vitest";
import { checkRelease, phases, Theme, Themed } from "./crop-test-owners";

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
