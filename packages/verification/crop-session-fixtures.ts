export const sessionFixtures = {
	cropSessionOrderBoxBatchSequence: "Update a label and run two commands in a real click.",
	cropSessionOrderFrameBatchWheelEvent: "Run both commands in a continuous event after an owner render.",
	cropSessionOrderBoxBatchCapture: "Translate and flip during the capture phase of release.",
	cropSessionOrderBoxBatchUp: "Translate and flip on box release.",
	cropSessionOrderFrameBatchCapture: "Translate and flip in frame capture.",
	cropSessionOrderFrameBatchUp: "Translate and flip on frame release.",
	cropSessionOrderShadowBoxBatchSequence: "Run two commands after a label change under a shadow root.",
	cropSessionOrderShadowFrameBatchWheelEvent: "Re-render during an input event inside a shadow root.",
	cropSessionOrderBoxBatchStopFlip: "Cancel a flip after accepting a translation.",

	cropSessionAcceptRetainWheelPanBefore: "Reject a pan before accepting wheel input.",
	cropSessionAcceptRetainSliderPinchBeforeCancel: "Reject a pinch before zoom and cancel the contact.",
	cropSessionAcceptRetainWheelTwice: "Decline two translations after accepting wheel input.",
	cropSessionAcceptRetainSliderTwice: "Decline consecutive edits with pending slider input.",
	cropSessionOrderFreeBoxReenterUndoRatio: "Reenter a rejected box source through a null source.",
	cropSessionOrderFreeFrameReenterUndoRatio: "Reenter a rejected frame source through a null source.",

	cropSessionAcceptBoxLimitRepeatRight:
		"Keep both the source origin and the number of saves fixed after four more zoom requests.",
	cropSessionAcceptBoxLimitRepeatSquareApiRight:
		"Keep both the source origin and the number of saves fixed after four more zoom requests.",

	cropSessionOrderFreeBoxRemountUndoRatio: "Remount a declined box and change its aspect ratio.",
	cropSessionOrderFreeFrameLargerRemountUndoRatio:
		"Remount a declined frame on a larger image before changing its ratio.",
	cropSessionOrderShadowBoxSequence: "Translate then flip inside a shadow tree on click.",
	cropSessionOrderShadowFrameContinuousMove: "Translate then flip inside a shadow tree on pointer movement.",
	cropSessionOrderShadowBoxContinuousScroll: "Translate then flip inside a shadow tree on scroll.",
	cropSessionOrderShadowFrameContinuousWheelEvent: "Translate then flip inside a shadow tree on wheel.",
	cropSessionAcceptBoxLimitSquareRight:
		"Zoom a free square with the keyboard to the default maximum and reduce its width.",

	cropSessionAcceptBoxSyncWheelEffect: "Run a command in an owner effect before the continuous event returns.",
	cropSessionAcceptFrameSyncPointerLayout: "Run a command in an owner effect before the continuous event returns.",

	cropSessionAcceptRetainWheelLabel: "Reject a translation labelled zoom-input after wheel zoom.",
	cropSessionAcceptRetainSliderLabel: "Reject a translation labelled wheel after slider input.",
	cropSessionAcceptRetainWheelPan: "Reject a pan after wheel zoom, then release.",
	cropSessionAcceptRetainSliderPinchCancel: "Reject a pinch after slider input and press Escape.",
	cropSessionAcceptRetainWheelArrow: "Use an arrow with a stationary finger before wheel zoom.",
	cropSessionAcceptFreeRetainSliderFlip: "Flip with an unmoved contact before changing the slider.",
	cropSessionAcceptBoxSyncEffect: "Write from an effect triggered by a synchronous click update.",
	cropSessionAcceptFrameSyncLayout: "Write from a layout effect during a click.",
	cropSessionAcceptBoxLimitRight: "Reduce width then zoom to the limit before pressing ArrowLeft.",
	cropSessionAcceptBoxLimitBottom: "Reduce height then zoom to the limit before pressing ArrowUp.",
	cropSessionAcceptBoxEmpty: "Cancel the first box proposal and inspect the focus order.",
	cropSessionAcceptFrameEmpty: "Cancel the first frame proposal and inspect the focus order.",

	cropSessionOrderBoxDuringLoadEqualBack:
		"Return to a same-size box after interrupting the first replacement proposal.",
	cropSessionOrderFrameDuringLoadEqualCancelBack:
		"Cancel a replacement proposal in frame mode and return to the same URL at equal dimensions.",

	cropSessionOrderFrameStillWheelPressure: "Vary pressure without moving after wheel zoom.",
	cropSessionOrderFreeFrameStillSliderPairEscape: "Press Escape after zoom with two unmoved contacts.",
	cropSessionOrderFrameStillWheelSavedAbort: "Cancel the contact after wheel zoom commits.",
	cropSessionOrderFreeFrameStillSliderBlur: "Blur during a slider change with a stationary contact.",
	cropSessionOrderFrameDeclineWheelKey:
		"Keep the wheel series when an owner declines a key by returning its previous selection.",
	cropSessionOrderFrameDeclineSliderController: "Decline a translation by returning the prior slider crop.",
	cropSessionOrderBoxContinuousMove: "Translate and flip in a single pointer move.",
	cropSessionOrderFrameContinuousNestedWheelEvent: "Replace a translation in a wheel handler before flipping.",
	cropSessionOrderBoxContinuousScroll: "Translate and flip in the same scroll handler.",
	cropSessionOrderBoxDuringLoadBack: "Return to the replacement URL inside its first load proposal.",
	cropSessionOrderFrameDuringLoad: "Replace a source while its first proposal is being handled.",
	cropSessionOrderFreeBoxUndoRatio: "Decline a replacement selection and then change the aspect ratio.",

	cropSessionOrderFrameReload: "Swap sources twice on pan release and immediately reload the first photo.",
	cropSessionOrderBoxReloadKey: "Return to the first source after resizing and stepping by keyboard.",
	cropSessionOrderBoxLabelKey: "Forward a real handle keyboard event to a controller translation.",
	cropSessionOrderFrameLabelLoad: "Issue a translation labelled image-load during a pan.",
	cropSessionOrderFrameNestedZoomEffect: "Issue an inner translation after cancelling a zoom with event metadata.",

	cropSessionOrderFrameSwapWheel: "Replace the photo during wheel input.",
	cropSessionOrderFrameSwapSliderBack: "Switch photos twice from slider input.",
	cropSessionOrderFreeBoxSwapKey: "Replace the photo during an uncontrolled arrow command.",
	cropSessionOrderFreeFrameSwapControllerBack: "Return to the original URL from an uncontrolled translation.",
	cropSessionOrderFrameRejectWheelKey: "Cancel an arrow after wheel input.",
	cropSessionOrderFrameRejectSliderController: "Cancel a translation after slider input.",
	cropSessionOrderFrameStillWheel: "Release a stationary contact after a wheel change.",
	cropSessionOrderFreeFrameStillSliderPair: "Release two stationary contacts after slider input.",
	cropSessionOrderBoxNestedEffect: "Cancel an outer command and accept an inner one from an effect.",
	cropSessionOrderFrameNestedClick: "Replace a cancelled imperative command from inside its callback.",
	cropSessionOrderBoxSequence: "Translate then flip in the same click.",
	cropSessionOrderFrameSequence: "Read the translated frame before flipping in the same click.",
	cropSessionOrderBoxLabelDrag: "Issue a translation labelled drag during a handle resize.",
	cropSessionOrderFrameLabelPinch: "Issue a translation labelled pinch during a pan.",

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
