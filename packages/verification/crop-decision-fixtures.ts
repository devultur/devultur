export const decisionFixtures = {
	cropDecisionBoxCommand: "Set a crop during a box release.",
	cropDecisionFrameCommand: "Set a crop during a pan release.",
	cropDecisionBoxNativeWindow: "Edit the crop in a window capture after a stopped release.",
	cropDecisionFrameNativeDocument: "Edit the crop in a document capture after a normal pan release.",
	cropDecisionBoxButtonRotate: "Adjust a rotated crop during resize, then release.",
	cropDecisionBoxButtonFlip: "Adjust a flipped crop during resize, then release.",
	cropDecisionBoxPhoto: "Replace the controlled photo when releasing a resize.",
	cropDecisionFramePhoto: "Replace the controlled photo when releasing a pan.",
	cropDecisionBoxAncestor: "Render a choice in a React ancestor before editing again.",
	cropDecisionFrameDocument: "Read the choice in the document before an independent edit.",
	cropDecisionHandoffRepeat: "Snap two moves to the same row after changing contacts.",
	cropDecisionHandoffReturn: "Correct a pan return after changing contacts.",
	cropDecisionHandoffStep: "Move after a key on the remaining contact.",
	cropDecisionHandoffStop: "Stop capture on the final contact and hover afterward.",
	cropDecisionZoomSlider: "Snap consecutive slider inputs to one selection.",
	cropDecisionZoomWheel: "Snap a wheel burst to one selection.",
	cropDecisionZoomController: "Snap two controller zoom calls to the same selection.",
	cropDecisionZoomReturn: "Correct the second slider input back to its starting selection.",
};
export type DecisionFixture = keyof typeof decisionFixtures;
export function isDecisionFixture(fixture: string): fixture is DecisionFixture {
	return Object.hasOwn(decisionFixtures, fixture);
}
