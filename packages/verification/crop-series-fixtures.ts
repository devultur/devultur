export const seriesFixtures = {
	cropSeriesBoxKeydown: "Separate release from an earlier native keydown listener.",
	cropSeriesFrameFocusin: "Separate release from an earlier native focusin listener.",
	cropSeriesBoxFocusout: "Separate release from an earlier native focusout listener.",
	cropSeriesFramePointercancel: "Separate release from an earlier native pointercancel listener.",
	cropSeriesBoxContextmenu: "Separate release from an earlier native contextmenu listener.",
	cropSeriesFrameDblclick: "Separate release from an earlier native dblclick listener.",
	cropSeriesSliderNext: "Start another slider series after a raw return to the origin.",
	cropSeriesWheelNext: "Start another wheel series after a raw return to the origin.",
	cropSeriesSliderAdjust: "Correct the final slider proposal when it returns to the origin.",
	cropSeriesWheelAdjust: "Correct the final wheel proposal when it returns to the origin.",
	cropSeriesSliderPhoto: "Change photos while the zoom slider is active.",
	cropSeriesWheelPhoto: "Change photos before the wheel commits.",
	cropSeriesBoxTranslate: "Correct a translation issued from a box release.",
	cropSeriesFrameTranslate: "Correct a translation issued from a frame release.",
	cropSeriesBoxKey: "Correct a keyboard proposal without flushing in the consumer.",
	cropSeriesFrameKey: "Correct a keyboard proposal on the fixed selection.",
	cropSeriesBoxStop: "Stop a box release in document capture and hover after it.",
	cropSeriesFrameStop: "Stop a pan release in document capture and hover after it.",
	cropSeriesBoxClick: "Run an earlier click listener after stopping the release.",
	cropSeriesFrameKeyup: "Run an earlier keyup listener after stopping the release.",
	cropSeriesFrameMouse: "Install window mouseup before mounting and edit after release.",
	cropSeriesBoxPhoto: "Replace the source in document capture during a resize.",
	cropSeriesFramePhoto: "Replace the source in document capture during a pan.",
	cropSeriesPinchPhoto: "Replace the source on the first contact release of a pinch.",
	cropSeriesPinchArrow: "Pinch again after an arrow and lift either finger first.",
	cropSeriesPinchZoom: "Pinch again after an imperative zoom and lift either finger first.",
};
export type SeriesFixture = keyof typeof seriesFixtures;
export function isSeriesFixture(fixture: string): fixture is SeriesFixture {
	return Object.hasOwn(seriesFixtures, fixture);
}

export const nextInput: Partial<Record<SeriesFixture, string>> = {
	cropSeriesBoxClick: "click",
	cropSeriesFrameMouse: "mouseup",
	cropSeriesFrameKeyup: "keyup",
	cropSeriesBoxKeydown: "keydown",
	cropSeriesFrameFocusin: "focusin",
	cropSeriesBoxFocusout: "focusout",
	cropSeriesFramePointercancel: "pointercancel",
	cropSeriesBoxContextmenu: "contextmenu",
	cropSeriesFrameDblclick: "dblclick",
};
