# Verify the media UI

Use Node 24 or later and the workspace lockfile. From the repository root run `pnpm install --frozen-lockfile`. Browser work also needs `pnpm --filter @devultur/verification exec playwright install chromium firefox webkit`. Add `--with-deps` on a fresh Linux runner with package installation privileges. No app build, account or external media is needed.

## Follow progress locally

When you run `round`, `run`, `challenge` or `oracles`, open the file URL printed to stderr. The HTML page
refreshes every two seconds. It shows the current check, remaining work, elapsed time, mutations and issues.
Closing the page leaves verification running. Each run keeps its own page in
`.scratch/verification/runs/<run-id>.html` alongside the JSON report. No server or additional installation is needed.

The page stops refreshing on completion or interruption. After 30 seconds without an update, it flags the last snapshot as stale. A completed count includes failures and blocked checks.
Use the final verdict and the round's Markdown report for review.

## Required step for every review round

Run one full campaign per clean candidate alongside both independent reviews and CI. Use the same commit and base for all three. A review of the fixes can use the campaign already running on that commit. A new round number alone does not require another run.

If a confirmed finding requires changing the candidate, stop the campaign and let both reviews finish. Record the interrupted stage and any available evidence. Report the combined verdict, including the severity, impact and planned fix for each distinct finding. After committing the fixes, start the next campaign and both reviews together. Only a complete pass and clean reviews on that candidate close the round.

Run the following command from the clean checkout. Use the target branch for the base and the candidate branch for the head. For a PR that already includes the toolkit, the head defaults to `HEAD`.

```sh
pnpm --silent verify:media round --number 28 --base <PR-base> --head <reviewed-ref> --json
pnpm --silent verify:media evidence --run <returned-run-id> --markdown
```

The command records both commits when a stacked branch supplies the verifier. Update the verification branch onto the reviewed commit first. If the candidate already includes the toolkit, its entire tracked tree must match the verification checkout. Otherwise the runner compares all packages except the toolkit. The plan uses the actual PR diff. A dirty checkout blocks verification, including untracked files hidden by Git status settings. Moving or deleting either ref invalidates the result and keeps the measurements. Pass an optional `--seed` to replay the second seed. The fixed seed is 42.

Each round runs doctor for each engine, audits the maps and records the plan. A clean preflight starts the deep browser suite across Chromium, Firefox and WebKit, the reach oracles and all mutation challenges. The runner shares the original measurements between the checks and their challenges. It verifies coverage against the catalog and saves JSON and Markdown under `.scratch/verification/runs/` using the same run ID. Progress goes to stderr. Use the explicit run ID even when the command exits nonzero. If an interruption prevents the runner from producing an ID, record the commit and last reported stage.

Include the Markdown in the PR along with both reviews and CI. Resolve failures and surviving mutations before continuing. Record blocked checks and rerun on a compatible host. Never reuse evidence from an earlier commit or report partial coverage as a pass.

## Review a change

Replace `<PR-base>` with the target ref. Start with the first two commands.

```sh
pnpm --silent verify:media plan --changed --base <PR-base>
pnpm --silent verify:media run --changed --base <PR-base>
pnpm --silent verify:media capabilities
pnpm --silent verify:media describe player.reach
pnpm --silent verify:media plan --file packages/primitives/src/video-player/controls-reach.ts
pnpm --silent verify:media audit
pnpm --silent verify:media run player.layout player.focus --engine chromium,firefox
pnpm --silent verify:media challenge player.reach
pnpm --silent verify:media challenge image.cropper --engine chromium,firefox,webkit
pnpm --silent verify:media challenge transcript.panel upload.zone --engine chromium,firefox,webkit
pnpm --silent verify:media run --profile deep --engine chromium,firefox,webkit --challenge
pnpm --silent verify:media evidence --run "$run" --markdown
```

Every command accepts `--json`. With `--silent` pnpm leaves stdout to the tool. The default is JSON except for Markdown evidence. Only `pass` exits zero. A failed assertion wins over any gap. All blocked checks or an empty run return `blocked`. A mix of passes and gaps returns `partial`.

Without selectors, `run` and `challenge` cover all features. IDs, changes and repeated `--file` arguments form a union. Without a base, `--changed` compares with HEAD. With a base it compares with the merge base. Both include staged, unstaged and new non-ignored files. Deletions and both sides of renames count. Shared or unknown paths expand to every feature. Selection is a heuristic. Review the [maps](../packages/verification/features) against the diff. Audit validates references, asset presence, unique mutation anchors and check reachability. It cannot establish the meaning of a check.

The default engine is Chromium and the default profile is standard. One engine runs at a time. Each check gets a fresh context. Quick samples two phone widths. Standard covers eleven from 320 to 800 CSS pixels. Deep adds five layouts at 61 widths from 480 through 960 in 8px steps, each at 14.56, 15 and 16px root fonts. A reach challenge also runs the sweep to catch the old stack walk. Each mutation runs once on the first selected engine with a passing original. It gets a fresh Vite server and cache or a separate Vitest process and cache. The transform requires a unique match. Only the failed assertion named in the mutation’s `assertion` field counts. A different assertion or a surviving mutation fails the challenge. No source file is rewritten.

The verifier closes each Vite server and invalidates the transformed modules in every environment. This releases cached code and source maps even if Vite's resolver still holds the environment. A shutdown error remains a separate blocked observation. A timeout never counts as a caught mutation.

The Vite app resolves package imports to source. It binds only to loopback on port 5217. Set `MEDIA_PORT=5271` to change it. Leave other listeners alone. The [generator](../packages/verification/generate.ts) uses ffmpeg with libvpx. To regenerate the three 12-second WebM clips, captions, transcript, storyboard and orange sprite run `pnpm --filter @devultur/verification fixtures`.

In the default player each sample must reach the slider control that receives pointer events or one of its children. The `nested` fixture deliberately centers the play button in a custom wrapper. Both before and after metadata loads, its center must match the player center and its visible 64px circle must intercept part of the seek bar. All other samples must reach the slider control. The check samples three lines across the bar and allows one CSS pixel of rounding at the circular boundary. It checks the opacity of the play button and its ancestors. Once metadata loads, a positive duration must enable the slider. A 75% seek in the default, nested and split layouts must put both the video and the controller within half a slider step of the target.

## Explore

The `cropBox` and `cropFrame` fixtures move or zoom a two-color synthetic photo. The checks decode each output
and compare its dimensions, colors and corner alpha. The box holds the callback open across a second press.
`cropReject` checks an undersized local URL. `cropUpload` cancels and reselects the same file in Spanish,
then checks what reaches the simulated Convex upload hook. The hook retains the file in memory.
The frame check samples the color at (54, 48) to distinguish the encoded 3× zoom from the full frame.
`cropInitial` checks the picked file's initial selection and the return to English descriptions.
`cropCancelled` records proposals and commits across equal-sized and larger replacements.
`cropTurn` and `cropControlled` exercise the image bounds after rotation and with an externally supplied
rectangle. `cropTurnWide` compares the rounded height with the handle ranges. `cropTurnFree` checks that
a quarter turn honors a reachable minimum width and decodes the resulting file.
`cropTurnOdd` and `cropRestoreFree` return to the original orientation with `setCrop`. Both export at
native resolution so the two pixels across the color boundary pinpoint the crop origin without resampling.
`cropMinimum` raises the requested width on an equal-sized replacement and compares the proposal, commit and file.
`cropEdges` presses each horizontal edge inward at the minimum width. The selection must stay put, and
a cancelled replacement must remain disabled until a real resize commits a new selection.
`cropPinned` repeats the inward keys with the crop touching the top boundary. Moving the selection to the
right must still enable confirmation even though the dimensions stay the same.
`cropShort` checks the bottom edge when the requested minimum height exceeds the photo. `cropTurnWide`
and `cropCustomHandles` check both handle ranges after moving the rotated selection down and up.
`cropRounded` and `cropHalfPixel` cover heights of 481.5 and 607.5 image pixels before rounding, at
one and two source pixels per keyboard step respectively. Neither an inward
key on an upper handle nor a pointer drag on the top edge may move the selection. The same down arrow
on the selection itself must still move it and enable export.
The drag checks on both photos expand the top edge and exercise pointer cancellation, Escape, returning to
the minimum, and releasing an actual resize. Only the last gesture should commit and enable export.
They also exercise returning exactly to the pointer origin and moving parallel to the edge.
`cropSaved` and `cropFrozen` keep the first committed rectangle while a smaller replacement is visible.
Cancelling the drag must preserve that rectangle even if the app froze it.
The boundary checks use a 1:1 scale. A release directly at the image boundary or after crossing it must
export the crop at x=80. Returning through that boundary to the starting point restores x=100 without
committing. A keyboard edit before the drag threshold must preserve the original object on Escape.
When the app rejects restoring x=100 on the smaller image, `cropRejectOrigin` requires exactly one new
commit at x=80 and a successful export of that selection.
`cropOwnerPress` changes the crop inside the selection's pointer-down handler. The two unmount
fixtures remove the cropper during an active drag and check that the SDK restores the original
rectangle without changing a reference the application retained or froze.
`cropSdkHandle` and `cropSdkSelection` mount parts imported directly from UI SDK under the Devultur root.
They edit by keyboard between pointer-down and the first movement. Escape preserves the published object.
If that object is outside a smaller photo, the active crop rolls back to the accepted keyboard edit.
`cropSmallerOrigin` checks both that fallback and an alternative accepted by the viewport. The resulting
PNG must start at x=40, or x=41 after ArrowRight.
`cropRootRender` puts the viewport in the root's render function. After Escape the decoded PNG must
place the original red-to-blue boundary between pixels 109 and 110.
The press checks combine both selection imports with children and custom root rendering. When the app
selects x=120 during the press, the exported PNG must place the boundary between pixels 89 and 90.
`cropSdkAncestorPress` changes the crop in the viewport after the SDK has started handling the
selection press. The gesture still starts at x=100, and the PNG boundary stays between pixels 109 and 110.
`cropHandleAncestorParallel` repeats the viewport edit with a horizontal drag along the top handle.
The crop must return to x=100 even if a keyboard edit intervenes and the dimensions stay the same.
`cropResizeAfterKey` applies the same two moves together and in separate frames after ArrowUp.
Both paths must commit x=100 and export the same 800×481 region.
For a completed resize followed by a key, wait for the controller to show the movement.
`cropDelayedResize` defers the first preview for five animation frames. The key must see row 42
and commit row 41 once. The interleaved cases deliberately send inputs without that wait.
`cropInterleavedKey` presses ArrowUp between two moves in the same frame. `cropKeyedReturn` presses
ArrowDown after a resize and then returns through a clamped position. Both compare the final commit
with the exported region. `cropRejectOnce` counts restoration requests. `cropCancelAtAccepted`
checks that Escape and pointer cancellation do not repeat the viewport's commit.
`cropControlledRelease` releases before React renders the final proposal and compares the committed
region with the exported PNG. `cropControlledRestore` checks the opposite order. The owner replaces
a discarded preview before release, and the earlier preview must never be committed.
`cropDuringRelease` checks the same decision during pointerup, both in the owner’s event handler
and while cancelling the last movement. `cropFrameRelease` delivers pointerup in a second callback
of the movement's animation frame. `cropBatchedOwner` compares batched replacements with and without
cancellation against the saved coordinates and decoded PNG. `cropPendingSave` holds a keyboard save
open during release and export. `cropCloseOnRelease` removes the editor during pointerup.
`cropNextGesture` presses again and cancels without a render between gestures. Each must preserve
one commit for the first release. `cropReleaseHandoff` adds a final movement before the same release
and tests cancellation via Escape and window blur. Check the parent selection on close and the
exported PNG after another press. `cropOtherPointer` closes the editor by touch or pen while the
mouse is still dragging. The second device must never commit the mouse selection.
`cropNextPressOverride` covers a replacement in the same batch as the next press. `cropNextPressOrigin`
lets that second press render before moving and cancelling. Both compare the saved coordinates with the PNG.
`cropHandoffOwner` keeps the parent's decision visible after the editor closes on release.
`cropCloseFromOwner` also closes from an ancestor, a custom root and a handler installed after pointer-down.
`cropCloseAfterFrame` reads the controller in the next callback of the movement frame, before
`pointerup` can flush a pending update. The restore starts from a preview at y=55 and must show
y=41. The replacement must show y=44. Then check the parent and saved events after closing.
`cropSecondPress` checks that a second handler's edit
never enters the first commit. `cropStoppedRelease` and `cropCaptureRelease` close while stopping
propagation. `cropStoppedOpen` stops the event while the editor stays mounted. The first release must
finish before another press, Escape or window blur, and also when the user waits. Repeat with a pen
hover after release, a second ArrowUp and two clicks on the handle. Hover must leave y=39 intact,
the key must commit y=38 after the drag, and only the second click should reach the parent. An immediate
controller edit saves y=20 after the drag. Repeat both edits with propagation enabled.
For `cropStoppedOwner`, the parent changes the selection to y=44 on a separate double-click in the
same task. The release must save y=39 first, with or without a rendered preview. `cropOpenOwner`
checks that the bubbling release also saves the original y=39 when the two updates share a batch.
For `cropHandleEdit`, `cropViewportEdit` and `cropAncestorEdit`, change the selection during release.
Compare the controller and drag commit with the decoded 800×496 PNG. Its first pixel must be green,
matching row 44 of the source image. `cropCaptureSwap` and
`cropCaptureRemove` replace the root or remove the handle in capture. The bubbling callback must
still run once unless the handler stops propagation. Repeat with and without an outstanding frame.
`cropRetiredHandler` keeps the same elements and removes the root callback in capture.
`cropKeyedHandler` moves a keyed handle and supplies a new handler on its render element. Check that
only the current callback runs and that the controller, commit and first PNG row still agree.
`cropMemoHandle` and `cropMemoSdk` repeat the retirement for memoized handles from both packages.
`cropFocusHandle` and `cropFocusViewport` switch the render function on and off without changing the tag.
Both ArrowUp presses must reach the same focused node and the PNG must start at y=58.
`cropInsideFunction` and `cropInsideElement` create the handle inside the viewport render. The bubble
callback adjusts the crop from row 44 to 45. Stopping in capture leaves row 44. Check the event order,
controller, PNG height and first pixel. `cropForwardedHandler` retires a callback through a wrapper.
`cropInsideForward` repeats the tag change with that wrapper inside the viewport and `cropForwardFocus`
checks that its top edge retains keyboard focus across the render change.
`cropSlotTag`, `cropSlotKey`, `cropSlotViewport`, `cropSlotFunction` and `cropSlotForward` retire a handler
while changing the rendered tag or key. Only capture should run and the PNG should start on green row 44.
`cropLayoutBubble` changes an enclosing layout. `cropWrapperDefault` relies on the wrapper's own default
when `render` is undefined. Both must reach row 45 unless capture stops propagation. `cropOmittedFocus`
adds and removes the render prop entirely between ArrowUp presses on the same focused control.
`cropDropRender` returns to the default handle at row 44. `cropChangeRender` changes from JSX to a
function whose handler advances to row 45. Neither should run the retired callback.
`cropInsideFixedPosition`, `cropInsideFixedElement` and `cropSlotFixed` repeat the release with the
position set inside the wrapper. Verify the active callback and the first PNG row when the host tag
changes in a viewport function, a JSX render or the viewport children.
`cropSlotLayout`, `cropSlotCustomViewport` and their `cropInside` variants retire or replace the
release callback. A retired handler leaves row 44 intact. Its replacement advances to row 45.
`cropInsideFixedJsx` changes the render mode on a top edge. `cropInsideDropSection` and
`cropInsideDropKey` drop the custom host. The root must still receive the release unless capture
stopped it. `cropLayoutFocus` mounts a stable frame component and checks both keyboard steps.
`cropRemovePlain` and `cropRemoveFrame` remove the control in capture. Check that the release reaches
the root before the edge disappears, unless capture stops propagation.
`cropInsideForwardPair` and `cropInsideFixedPair` replace the callback through a forwarded viewport.
`cropSlotForwardPair` and `cropSlotFixedPair` retire it. Check the PNG at (0, 0) against the pixel
at x=100 in the source. Row 44 is green, row 45 yellow and row 58 cyan. Moving the crop down one
pixel without changing its size must fail the check for rows 45 and 58.
`cropSlottedConfirm` checks that a disabled clone exports nothing before the enabled control exports
one file. `cropInsideClonedHandle` checks the class and event supplied by the slot. `cropInsideDefaultSection`
and `cropInsideDefaultFunction` remove an override in capture and restore the wrapper’s own callback.
`cropInsideThemedHandle` checks the nearest SDK attributes provider. Repeat these checks after upgrading the SDK.
`cropInsideLocal` replaces the handle on pointer entry without rendering its parent. Check that the
new section stays connected through release. `cropInsideClonedLabel` checks the label, panel class
and callback added by cloning. Both cases must commit row 45 and export a yellow first pixel.
`cropInsideLocalComponent` repeats the local replacement with components forwarding refs and props.
`cropInsideAddSection`, `cropInsideAddViewport` and `cropInsideDropViewport` alternate a default
section and explicit JSX. The actual host of each control must survive independently. Check that
bubbling selects the yellow row at 45 and a stopped release keeps the green row at 44.
`cropInsideThemedSwap` repeats the host change under a nested SDK provider. Also check the theme attribute.
`cropSharedHandles` and `cropSharedTags` share a renderer across two edges. Check the names through
both refs in the callback and the identity of the mounted nodes. `cropInsideOwnTheme` moves the
provider into the wrapper itself. Removing the override must keep the themed target connected
through release. All three must commit row 45 and export the yellow source pixel.
The inner-theme cases place the SDK provider inside the component. Change the tag, key and render
mode at row 39, or retire the explicit section in capture to recover the wrapper default. Compare
an already rendered move to a move flushed during release. The edge must stay connected through
both event phases. `cropThemeTyped` customizes a direct child by its public component type. Confirm
the accessible name and the single adjustment to row 45 against the decoded PNG.
`cropThemeParentAdd` and `cropThemeParentDrop` place the adjustment on the root instead of the
handle. The table in `crop-inner-theme.test.tsx` crosses both listener locations with every directed
transition between the default, JSX div, JSX section, keyed section, function div and function section.
Test the pending move, capture before the preview, and capture after the preview.
`cropThemeCallback` and `cropThemeBareCallback` let a themed wrapper reinstate its own default
callback. The parent must still receive the release with capture props or onDoubleClick. Check
SDK handle filtering by child type. The `cropProvider` cases compare the actual viewport, selection
and handle tags. Omission and inherited properties preserve the caller's section. An explicit
undefined restores the standard div, while an explicit replacement produces an article.
The `cropThemeResolved` cases use the actual element returned by each layout after child filtering,
theme application and defaults. Compare adding, replacing and retiring release listeners across
handles, selections and viewports. Switch between native tags and components forwarding refs in both
directions, including removal of a previous listener. Include unrelated focus tracking, nested themes, memoized wrappers
and forwarded refs. The pending case uses clientX=502 so the final move changes the renderer before
capture. The other two change it in capture with or without a rendered preview. Require a connected
target, one adjustment and a yellow first pixel in the 800×495 PNG.
Repeat through a class, a lazy layout that filters children by type, and a context consumer.
Change the key of a rendered component and switch components with default or composed handlers.
The stable-child case caps state updates to turn a potential render loop into a countable failure.
Its ref must measure once. The lazy adapter depends on the React 19 lazy initializer and payload,
so include these checks when upgrading React.
The `cropThemeResolvedHost` cases measure a stable context consumer and replace a handle,
selection or viewport as its child listener changes. Keep one handle connected throughout
dispatch. Check that the replacement mounts once with a live section ref, including when
a fragment or context provider wraps it. React may render a replacement to determine its
handlers before release. The Suspense boundary must defer mount effects until the event ends.
The root cases change the tag, key or rendering component while adding, replacing or removing
the handle callback. A removed callback leaves the green pixel at row 44. An added or updated
callback commits row 45 once and exports the yellow pixel. A stale callback would move to row 46.
The scope fixtures nest a host inside HTML containers in both directions. They also switch the
outer and inner components together under a fragment or provider. Only the matching slot can
supply its handler. Check connection and uniqueness during the release and inspect the first PNG pixel.
Repeat with a stable renderer that changes its host tag or key, adds or removes a fragment
or provider, or includes decorative siblings. A wrapper and its child can share a tag and key. Reorder the wrapper and an unrelated
sibling both with and without keys. A decorative overlay can use the cropper prefix, and a
forwarding component can add or drop a container. Check the slot and handle remain unique and
connected, and count the release callbacks. The wrapper must never receive the slot's handler. Select only an unambiguous cropper slot and preserve the original path during dispatch.
Keep an outer callback when inserting or dropping an inner container, including reordered
branches and repeated tags. Test removed components that supply their own handler, clone the
control or compose a listener. Check that only the current adjustment reaches the export.
The controlled owner corrects a key proposal to row 44 before the SDK commits. A release there
must not save twice. Moving back to the original proposal at 41 must save the real move.
Also check a rendered correction at 44 before ordinary pointer release, including the green PNG pixel.
Without a keyboard step, snap the box to row 30 and pan the frame to row 70. Verify the visible
crop before release, the final commit and the magenta or white pixel in the exported file.
Reorder public controls outside their render prop. Repeat with a decoration, a second handle
and a change of depth. Require one callback for the top edge and none for the decoration.
Change the slot's tag or key next to a React icon. Repeat while inserting and removing the icon.
Move two handles under a shared parent, with and without an adjacent icon, in both directions.
Also reorder a group with two handles and another with a custom icon. Add and retire a layout
that clones the public control or composes a handler. Only the active control may adjust the crop.
Repeat grid snapping with two moves in one cell, reusing the same selection. A return to the raw
origin that snaps to row 64 must commit that row and export the marked pixel.
After a cancelled arrow, zoom or imperative change, move again and verify a single final drag commit.
A stopped release without any key must also clear the dragging state.
Split a group of three handles, then bring keyed controls back together. Add or remove a layout
that clones a public part next to a sibling icon or handle. Require the upper edge to receive the
current listener exactly once and check the first exported pixel.
In box and frame modes, reject an arrow after moving the pointer. Release in place and on the initial
row. Only the former should save. Check pending grid proposals in one cell, an adjusted return to
row 64 and a snap back to the unchanged origin. A stopped pan must ignore subsequent hover. With two contacts, lift the first before moving the second and require exactly one save at the final release.
Apply an independent owner edit immediately after release. The saved value belongs to the gesture
while the next export reflects the owner's new crop. For rotate, flip, slider and wheel changes,
release both with and without another move. Also move after an identical or rejected controller write.
A release without a key must discard a drag when the source changes. An ancestor or document handler
can synchronously accept row 43. Keep that decision if the parent independently sets 44 after dispatch.
Lift either of two fingers first, then exercise a repeated cell, a corrected return, a key and a stopped
capture with the other. Compare the commit and PNG. A slider or wheel burst can resolve to the same
600-pixel width twice. Save it once, and skip the save if the burst ends at the original selection.
Retain the current shared listener when adding, removing or updating a group. Repeat with an internally
positioned control and a cloning layout beside the group.
Replace the image on release in both modes and check the second photo's distinct first pixel. No
drag from the previous photo should be saved. When an ancestor or document handler reads row 43
during release, a later owner edit to row 44 must not replace that decision. Exercise batched and
synchronous stops on a handle and viewport. Test a controller translation separately from a resize.
Lift either of two contacts first and continue with the remaining one, including a snapped return,
an intervening command and a stopped release. Reuse one accepted selection across successive
slider, wheel and controller zoom changes and verify the saved width against the decoded file.
Replace, introduce and remove the callback of a shared group. Repeat with a stable layout that
clones both children and an opaque control next to a nested group.
Do not save the preceding drag again if a command commits during release. Check controller writes,
adjusted rotate and flip commands, and early native mouseup handlers. A slider input at 1.8 must
produce a 532×333 region starting at (234,123), including the marked first pixel after release.
Keep repeated keys local to their group and resolve a cloning layout through nested HTML or a fragment.
End slider and wheel interactions at their original raw value. Check a corrected return, a second
series after an external edit, and replacing the photo with a pending commit. Center synthetic
wheel and pinch input on the actual selection, including the viewport padding.
Correct keyboard and controller positions in the owner without an explicit flush. Compare the
accepted crop and exported region. After an intervening arrow or zoom, finish a pinch in both
contact orders and verify its reason, final pointer and PNG size.
Stop the release in document capture and check the save before hovering. Also install native
click, keyup and mouseup listeners before mount. An earlier window capture can run first. Its
separate edit must not replace the release coordinates. Change a local key reused by another
group and test insertion or replacement of a shared cloning or listening layout.
Change photos during a command, including a cancelled proposal and a round trip to the
same URL. Check the exported photo and coordinates against independent PNG channel markers.
With an uncontrolled selection, finish a pending slider or wheel change both before the new
image loads and after both loads. Count image-load notifications separately from old gestures.
The first pixel at x=100 marks row 32 for translations and row 48 for arrow keys. Shift only
the encoded origin down by one row in each mode and require the pixel check to fail.
Run controller commands in both React effect phases. Interleave a pan with the slider and
wheel in both orders and check which interaction saves before cancelling or releasing.
When a shared parent appears during release, also check callbacks from the member renderer
and from the enclosing group through separate containers. Add a sibling to a single control,
move an edge between two live groups, and resolve a cloning layout nested under another layout.
Exercise controller-supplied reasons and aspect ratio changes. Follow a pending wheel input with
a pinch that continues past the wheel pause. Alternate the slider and wheel in both orders.
Change the source inside the proposal callback, including a round trip during an uncontrolled
controller write. Keep a pending zoom through a rejected edit and through the release of stationary
contacts. Test a replacement issued by a cancelled outer command in an effect and a click. A
translation and a flip in one click must both save row 43. Read the first pixel from the opposite
edge of the source when checking the flipped PNG.
Issue commands labelled drag or pinch while a pointer is down. The label cannot trigger a rollback
or an extra save. Swap A to B and back to A in the release handler, including a synchronous
reload. A fresh load of the original URL invalidates the earlier gesture. Check translations
labelled as image loads and keyboard events forwarded from a handle. Nest a listening parent outside a cloning layout and a layout with individual edge
containers. Check the order of both callbacks, the stopped variant and the first yellow pixel.
For session fixtures the blue channel combines a photo marker and a 256-pixel tile index.
Decode the source coordinates from all three color channels. Shift x or y by 256 within the
source image and check that the PNG assertion detects the offset at the original dimensions.
A pressure-only move, cancellation, Escape or blur on a stationary contact must preserve an
accepted zoom. Check the selection before and after the zoom commits. Decline the following
command by returning a copy of the accepted crop as well as by calling cancel. Run a translation
and flip from scroll, wheel and pointer movement, including a replacement from inside the handler.
Change the photo again during an image-load proposal and let the replacement decode. Wait for
the image itself, then compare the exact source, proposal and commit sequence. Changing the ratio
alone must keep confirmation disabled after a declined replacement. Reconcile groups through
native and custom parents and require the selected edge, its container and its group in order.
Repeat the source interruption at equal dimensions. The SDK can skip its change callback in
that case. The returning image still needs a fresh proposal, one commit and the correct PNG marker.
Reject a zoom-labelled controller command or a pan and pinch by returning the same selection.
Before ending the zoom, release a stationary contact after a step or a flip. The release cannot
claim a pending zoom. Check the exact save reason and snapshot before and after its completion.
Inside a click, synchronously render the owner and issue commands from both effect phases.
Fail on a React flush warning. Shrink each axis separately before maximum free zoom and compare the
announced minimum with the current value and the next inward key. Cancel the first selection and
check focus recovery on a fresh photo. Exercise functional edge renderers that replace the handle
listener while the new group still requires its own callback.
Repeat a declined replacement after remounting only the image node. A new natural-size object
for the same source cannot re-enable a save. For every load notification check the phase, source,
reason, coordinates, dimensions, rotation and flips. Change the reported origin or reason without
touching the file to test those checks.
Run click, wheel, scroll and pointer movement on the command button inside a shadow tree. Check
the accepted translation before the flip, and inspect the reflected first pixel. For maximum free
zoom, start with a square crop on a wide photo and check the next inward key at the default limit.
An ordinary click exercises both phases of the default JSX and functional root renderers.
`cropImmediateCapture`, `cropImmediateBubble` and `cropImmediateDocument` call `stopImmediatePropagation()`
while changing the controlled selection. A later listener cannot run on that node.
Repeat the immediate stop on a handle and in viewport capture without an explicit root handler.
A separate edit to row 44 must not replace the release at 43 or generate a save for a return to 41.
Read the controlled selection at the end of the React handler and the commit after dispatch. For a previously installed document listener, read
the first controlled render after dispatch. Verify that restoring
y=41 adds no drag commit, replacing it with y=44 adds exactly one, and both PNGs match the controller.
`cropNativeCapture` and `cropNativeBubble` exercise both native stop methods. The remaining React handler still
decides the selection. `cropDocumentNext` and `cropAncestorNext` edit from an independent double-click
in the same task. The drag must save y=39 before the new edit.
`cropOpenOwner` and `cropStoppedOwner` require that order with and without native propagation.
`cropSecondPress` and `cropOpenKey` require the same boundary before a new press or key.
`cropFunctionHandler` removes a handle
callback from a render function during capture.
`cropNextInput` stops the native event immediately while the React ancestor only observes the release.
Send mouseup, keyup, focusin, focusout, pointercancel or contextmenu in the same task. Each case must
save y=39 once, before the separate edit. Verify the new selection and PNG at both y=41 and y=44.
`cropRenderRow` and `cropRenderChild` read the new row from an attribute or a child added in capture.
The rendered handler and first PNG pixel must agree on y=44. In `cropReadThenEdit` the ancestor only
reads the controller. Changing the parent to y=44 after dispatch must preserve the y=43 commit or the
return to y=41 without an extra commit.
`cropUnmountedHandle` and `cropReplacedRoot` change the event target on the last frame.
With the browser mouse, wait for the new root to decode the photo before releasing. `cropRemountedPhoto`
saves the final selection once. `cropReplacedPhoto` loads a different photo with the same dimensions
and must discard the old gesture. `cropPhotoOnRelease` changes the source in the release handler,
after the SDK has finished the gesture but before the controlled commit.
Require exactly one capture before the bubbling release on the replaced root. Check the saved selection
and the parent after teardown. Repeat with the
listener on an ancestor, rendered root and viewport. `cropCaptureCloseWithBubble` also closes during
capture while a second listener is present. The parent's replacement at y=44 must be the only drag commit.
`cropDelayedRoot` attaches the viewport after mount and compares its first released crop with the PNG. Completing the save must never commit a later controlled selection. `cropLatestEdit` checks that releasing after a zoom, a rotation or a
controller edit does not save that edit a second time. `cropReleaseSource` compares a synthetic release
with browser mouse input after the same keyboard edit.
The movement checks also move the entire selection away and back on each axis. The return through the smaller image's
right boundary must restore x=100. In `cropStepped`, moving one CSS pixel past the origin of an enlarged
photo must leave the crop at 168 source pixels wide, even if the SDK skips the final pointer callback.
The touch check dispatches two synthetic pointer presses before the primary contact moves. A second
finger must leave the original drag coordinates intact. Both `drag` and `pinch` are tested as controller
rotation reasons alongside keyboard rotation on the same free selection.
`cropAlternative` confirms the selection the app supplies while cancelling a replacement's initial crop.

The standalone transcript loads synthetic WebVTT cues with `fetchCaptionCues`. Tab lands on line 42. ArrowDown moves focus to line 43 without seeking. Enter seeks to 42 seconds. The linked transcript also exercises a refused track followed by renewed access. The `uploads` fixture sends synthetic files to a loopback PUT endpoint that hashes and discards the bytes. Its check compares each destination's SHA-256 digest with the corresponding input and verifies the rejected file and the storage key returned for each accepted file.

The `trackLifecycle` fixture holds an old response while the app removes a track, renews access and restores it. The check confirms the new lines survive the delayed response, the same DOM node keeps focus through a label change and a detached transcript leaves its loading state.

The `shorterTrack` fixture replaces a focused line during a delayed download and checks both recovery and leaving the list. The standalone transcript records every seek callback. Tab and ArrowDown must produce none and Enter must produce exactly one.

`focusTracks` checks reconnection during a pending download and selection of a preloaded track with taller lines. The focused line must fit inside the panel without moving the page.

`readingPanel` keeps focus on the fourth line while the viewer scrolls down 320px. Appending a line or editing the last line during the three-second pause must leave the panel and page at their previous positions.

`keyedTracks` uses cue start times as React keys. The check switches between equal-length tracks with taller translations and offsets of 100ms and one second. After React updates the list, the fourth line must be visible, focused and the sole Tab stop.

`sharedTracks` switches between two locales using the same file. The check also switches away from a cached file and back in a single update. Both paths must retain focus on option four and allow ArrowUp to move to option three even when React reuses the rendered list.

`localeTracks` shares one file across languages but keys each option by locale and start time. The translated options are 80px tall. The fourth option must be visible and the only tab stop after the new locale commits. The primitive test also holds back the adapter notification to check that an old locale cannot restore focus early.

```sh
pnpm --silent verify:media doctor
pnpm --silent verify:media launch --fixture default --engine chromium
# Save the returned session as id.
pnpm --silent verify:media doctor --session "$id"
pnpm --silent verify:media snapshot --session "$id"
# Save revision as rev. Use a ref from the tree or a named part.
pnpm --silent verify:media observe --session "$id" --expect above-seek
pnpm --silent verify:media drive --session "$id" --revision "$rev" --action tap --ref big-play
pnpm --silent verify:media observe --session "$id" --expect playing
pnpm --silent verify:media cleanup --session "$id"
pnpm --silent verify:media evidence --session "$id"
```

Take a new snapshot before each action and after `staleScreen`. Choose by role and name. The snapshot also lists pointer-only parts such as `big-play`, including in the `frame` fixture. Blocked observations stay in session evidence. Each new snapshot invalidates the previous revision. A source change requires a new session. Always clean up, even after a failure. Idle sessions expire after 15 minutes. The control socket is local to the session.

| Action | Arguments |
| --- | --- |
| click, tap | `--ref e3` or a listed part |
| press | `--value Tab` or another Playwright key |
| attribute | `--ref root --name data-started --value true` |
| style | `--ref controls --name margin-bottom --value 48px` |
| resize | `--value 438x800` for a 390px player with page margins |
| play, pause | No arguments |
| seek, volume | `--value 4` in seconds or `--value 0.5` for volume |
| caption | `--value es` or `--value off` |

Observe `above-seek`, `reach`, `focus`, `idle`, `playing`, `paused`, `caption` or `panel-scroll`. The last observation works in both `transcript` and `frameTranscript`. A successful drive only proves the action was sent. Inspect the measured values independently. Session JSON retains the action, ref, name and supplied value after cleanup. Use only synthetic values. Cleanup errors are recorded separately so they cannot hide a failed assertion.

## Moving controls and framed players

Run `pnpm --silent verify:media challenge player.reach` after changing how the player measures its controls. For event-driven checks the fixture suppresses 500ms intervals before the player mounts. This keeps polling from hiding a broken resize, mutation, hover, focus or transition listener. The fixed-height wrapper includes a neighboring note that grows, gains a margin, disappears mid-transition and is replaced.

The scripted animation, delayed animation and late stylesheet checks use real timers. Each allows 600ms after the position settles. The four-second playback check allows the periodic reads and requires zero root style writes.

The sound checks exercise controlled and native changes, agent attribution, keyboard adjustments, source changes and replacements of the video, the root tag and the whole player. They compare actual element properties with controller state without playing a clip. The lifecycle checks use a simulated clock and persisted page events for startup and rebuffering. They also verify interval cleanup on frame removal. The fixture imports the public `@devultur/react/agent` entry. Its synthetic HLS adapter holds the playing rendition at level 0 while tracking manual selections, automatic mode and writes that would flush the buffer.

Use `launch --fixture frame` to inspect the inner document. The browser suite checks fullscreen entry and exit, focus, and Space on the mute button. The `frameMetrics` fixture serves a local clip through a synthetic media path. Its check intercepts beacon calls while dispatching pagehide in each window. This verifies which window triggers the flush. It does not measure delivery.

## Reach oracle

The Vitest reporter records the expected and observed reach on the failing test. Only an isolated reach violation earns mutation credit. An unfinished hook, a suite error or an unhandled rejection blocks that credit even when the reach differs. A failed baseline assertion still fails the run. Inspect the saved measurements and error causes before retrying.

A full campaign requires the 13 named tests in [settings](../packages/verification/oracles/settings.ts), including the 95px regression. The isolated [runner](../packages/verification/oracles/runner.ts) preserves rejected cleanup callbacks before Vitest can discard an empty aggregate error. When upgrading Vitest, run the [error cases](../packages/verification/oracles/errors.test.ts) to check hook registration, cleanup and reporting.

The worker records fixture cleanup separately because it can finish after the test report. A missing or invalid cleanup record blocks verification. A rejected file or worker cleanup blocks mutation credit and leaves the reach measurements in the report.

```sh
pnpm --silent verify:media oracles --profile quick
pnpm --silent verify:media oracles --profile deep --seed 24789 --challenge
```

[fast-check and TanStack Oracles](../packages/verification/oracles/reach.test.ts) exercise seed 42 and a second seed, with 50, 400 or 2,500 layouts per seed. The suite also runs fixed histories, calibration and determinism checks. Use the failing example's replay command to repeat its seed and shrink path. A replay with `--mutation` should fail. Its report describes the direct replay. Only a challenge compares the original and mutant and counts detections. Preserve new reduced cases before fixing the implementation.

For `--path` replays, the runner requires one native execution record matching the property, source file, seed, path and outcome. A stale path that executes zero cases is blocked. A valid replay checks exactly one history even when the path has several shrink steps. The profile budget applies to full campaigns.

The generator uses 1/64px units. The model merges true intervals in the lowest bar's wrapper. Rails, parked drawers and separate siblings stay outside the stack. The driver shuffles registration order independently of geometry and rounds each DOM offset and height before calling the real reach observer. Root height, wrapper offset and local top each contribute at most 0.5px, giving a 1.5 CSS pixel tolerance. Border widths are integral. Generated rows touch, overlap or have a gap of at least 8px, avoiding ambiguous near-contact. A fixed regression registers the top row first and requires 95px of reach. The browser sweep separately checks rounding in real layouts.

## WebKit on WSL

Run `pnpm --silent verify:media doctor --engine webkit`. The verifier probes actual playback in an isolated WebKit process. A result of `sourceFree: true` means the clip did not play. The suite records the affected checks as blocked and continues with the others.

On Ubuntu 24.04, the system package `gstreamer1.0-plugins-good` supplies the WebM demuxer and VP8 decoder. If you cannot install system packages, extract these plugins from the distribution into the ignored verification directory. Use only packages from the system's trusted repositories. Run from the repo root.

```sh
(
  set -e
  mkdir -p .scratch/verification/gstreamer
  cd .scratch/verification
  work=$(mktemp -d)
  (cd "$work" && apt-get download gstreamer1.0-plugins-good)
  dpkg-deb -x "$work"/gstreamer1.0-plugins-good_*.deb "$work"
  for plugin in matroska vpx autodetect; do
    cp "$work"/usr/lib/*/gstreamer-1.0/libgst"$plugin".so gstreamer/
  done
)
pnpm --silent verify:media doctor --engine webkit
```

Only WebKit on WSL receives this additional plugin directory. Repeat the round after fixing playback.

## Evidence and limits

Use the returned `run` ID. Without an ID `evidence` reads the most recently written report. JSON reports in `.scratch/verification/runs/` retain the commit, dirty flag, source hash, selection and measurements. Keep raw reports local. Use synthetic data only. The [verification skill](skills/verify-media/SKILL.md) covers reviews and the [maintenance skill](skills/maintain-media-verification/SKILL.md) covers turning every new finding into a fixture, check and mutation.

- A missing WebKit decoder can stop a playback check on WSL. See the [playback probe](#webkit-on-wsl).
- Chromium emulates coarse pointers. Verify real touch, native fullscreen, assistive technology and adaptive streaming separately. The agent check uses the actual bridge with a synthetic manifest and reads the selected level at the adapter. It also checks that a mocked playlist 401 survives two successful agent actions.
- A three-line cue can clip in a short custom wrapper. A tall root cue can run under controls. Group transforms and moving a mounted player between documents are outside the model.

CI runs audit and quick generated checks through the normal Vitest discovery in `pnpm test`. To opt into browser CI, install the pinned browsers as above and add a separate step running `pnpm --silent verify:media run --engine chromium,firefox --profile standard --json`. Run WebKit on a supported host. Keep failures and blocked evidence visible.
