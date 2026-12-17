export const finalFixtures = {
	cropFinalBoxPlainBack: "Return to the original row before releasing in the same frame.",
	cropFinalBoxMouse: "Follow an immediate native stop on the handle with mouseup.",
	cropFinalFrameMouse: "Apply a mouseup edit immediately after the pan.",
	cropFinalFrameContacts: "Lift one of two contacts before panning with the other.",
	cropFinalBoxRepeat: "Release a second resize in the same grid cell with a pending preview.",
	cropFinalBoxReturn: "Snap the pending return to a new cell before release.",
	cropFinalBoxOrigin: "Keep the starting box despite pointer motion.",
	cropFinalFrameOrigin: "Keep the starting frame despite pointer motion.",
	cropFinalBoxCancelled: "Cancel an arrow after dragging and release without another move.",
	cropFinalFrameCancelled: "Cancel a key after panning and release without moving again.",
	cropFinalBoxBack: "Cancel a key and move the edge back to the press.",
	cropFinalFrameBack: "Cancel a key and pan back to the press.",
	cropFinalBoxEdit: "Stop the release immediately before the owner edits the box again.",
	cropFinalFrameEdit: "Pan after an arrow and edit the frame separately after release.",
	cropFinalFrameStop: "Stop propagation in capture and hover over the released viewport.",
	cropFinalFrameImmediate: "Stop all native listeners in capture and hover after panning.",
	cropFinalBoxRotate: "Continue a resize after a rotation button press.",
	cropFinalBoxFlip: "Continue a resize after a flip button press.",
	cropFinalBoxZoom: "Continue a resize after committing a slider change.",
	cropFinalFrameWheel: "Continue panning after a wheel commit.",
	cropFinalBoxSame: "Continue dragging after an identical controller write.",
	cropFinalFrameRejected: "Continue panning after a rejected controller write.",
};
export type FinalFixture = keyof typeof finalFixtures;
export function isFinalFixture(id: string): id is FinalFixture {
	return Object.hasOwn(finalFixtures, id);
}
