export const sessionFixtures = {
	cropSessionReasonAttachedWheel: "Forward an event while labelling a controlled command wheel.",
	cropSessionReasonAttachedDrag: "Forward an event while labelling a controlled command drag.",
	cropSessionFreeSliderLoading: "Finish an uncontrolled slider series while a new source is loading.",
	cropSessionFreeWheelLoading: "Finish an uncontrolled wheel series while a new source is loading.",
	cropSessionReasonDrag: "Use a controller command with an explicit drag reason.",
	cropSessionReasonPinch: "Use a controller command labelled pinch.",
	cropSessionReasonWheel: "Use a controller command labelled wheel.",
	cropSessionReasonSlider: "Use a controller command labelled zoom-input.",
	cropSessionReasonRatio: "Adjust the selection after an aspect ratio change.",
	cropSessionFreeWheelReturn: "Switch photos twice during an uncontrolled wheel series.",
	cropSessionFreeSliderReturn: "Switch photos twice during an uncontrolled slider series.",
	cropSessionWheelBeforePinch: "End the wheel series before holding a two-contact pinch.",
	cropSessionWheelBeforeSlider: "End the wheel series before a slider input.",
	cropSessionSliderBeforeWheel: "End a slider series before wheel input.",

	cropSessionBoxCancel: "Cancel the command while replacing its photo.",
	cropSessionBoxRoundTrip: "Return to the original URL inside a single keyboard command.",
	cropSessionBoxPhoto: "Replace the source in a controlled edge command.",
	cropSessionFramePhoto: "Replace the source in a controlled frame command.",
	cropSessionBoxController: "Replace the source when a controller translation is proposed.",
	cropSessionSliderReturn: "Return to the original URL before closing a slider series.",
	cropSessionWheelReturn: "Return to the original URL before a pending wheel save.",
	cropSessionBoxEffect: "Adjust a controller translation from a passive effect.",
	cropSessionFrameLayout: "Adjust a zoom from a layout effect.",
	cropSessionWheelFirst: "Start a pan before the wheel pause and cancel that pan.",
	cropSessionSliderFirst: "Cancel a pan after a pending slider input.",
	cropSessionWheelLast: "Release a pan with a pending wheel update.",
	cropSessionWheelPinch: "Release the primary contact first while a wheel change is pending.",
	cropSessionSliderPinch: "Release the secondary contact first while a slider change is pending.",
	cropSessionSliderLast: "Release a pan with a pending slider input.",
};
export type SessionFixture = keyof typeof sessionFixtures;
export function isSessionFixture(id: string): id is SessionFixture {
	return Object.hasOwn(sessionFixtures, id);
}
