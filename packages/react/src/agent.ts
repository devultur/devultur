"use client";

// Lets an agent use the player and the page's other components: `agent.snapshot()` lists each one with its state and
// the actions it takes (a player's `play`, `seek`, `setPlaybackRate`…), and `agent.act()` calls them through the
// component, so the app's callbacks see them and can refuse them. Create it once, before the page renders.
export { createAgent } from "@ui-sdk/react/agent";
