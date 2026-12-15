import { createControlsReach } from "../../primitives/src/video-player/controls-reach";
import { boxesOf, type Layout } from "./layout";

class Observer {
	observe() {}
	unobserve() {}
	disconnect() {}
}
class Box extends EventTarget {
	ownerDocument = {
		defaultView: Object.assign(new EventTarget(), { ResizeObserver: Observer, MutationObserver: Observer }),
	};
	children: Box[] = [];
	clientHeight = 0;
	properties = new Map<string, string>();
	style = {
		getPropertyValue: (name: string) => this.properties.get(name) ?? "",
		setProperty: (name: string, value: string) => this.properties.set(name, value),
		removeProperty: (name: string) => this.properties.delete(name),
	};
	offsetTop: number;
	offsetHeight: number;
	offsetParent: Box | null;
	constructor(
		public parentElement: Box | null,
		top: number,
		height: number,
		public clientTop = 0,
		public paddingTop = "0px",
	) {
		super();
		parentElement?.children.push(this);
		this.offsetTop = Math.round(top);
		this.offsetHeight = Math.round(height);
		this.offsetParent = parentElement;
	}
	contains(child: Box): boolean {
		return child === this || (!!child.parentElement && this.contains(child.parentElement));
	}
	get element() {
		return this as unknown as HTMLElement;
	}
}

export function drive(input: Layout) {
	const root = new Box(null, 0, input.height);
	root.clientHeight = Math.round(input.height);
	const reach = createControlsReach();
	const detach = reach.attachRoot(root.element);
	try {
		const groups = boxesOf(input);
		const origin = input.hasWrapper
			? Math.min(...groups.filter((group) => group.container === "stack").map((group) => group.top)) -
				input.inset -
				input.border
			: 0;
		const wrapper = new Box(root, origin, input.height - origin, input.border);
		for (const index of input.order) {
			const group = groups[index];
			if (!group) continue;
			const isWrapped = group.container === "stack";
			const isParked = group.container === "drawer";
			const drawerHeight = 100.375;
			const parent = isParked ? new Box(root, input.height - drawerHeight, drawerHeight) : isWrapped ? wrapper : root;
			const relative = isParked ? drawerHeight : isWrapped ? group.top - origin - input.border : group.top;
			reach.attachControls(new Box(parent, relative, group.height, 0, `${group.padding}px`).element);
		}
		return Number.parseFloat(root.style.getPropertyValue("--dvltr-controls-reach"));
	} finally {
		detach();
	}
}
