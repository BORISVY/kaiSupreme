// KAI's character seam (src/mochi/character.ts): the seven call sites keep
// their whole surface, and the factory now returns the new KAI renderer, which
// inherits the engine's simulation instead of replacing it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createCharacter } from "../src/mochi/character.ts";
import { BotEngine } from "../src/mochi/engine.ts";
import { KaiCharacter } from "../src/mochi/kai/renderer.ts";

const CONTRACT = [
  // Appearance / layout
  "isMini", "bodyColor", "particleOverhang", "onDizzy",
  // Eyes, emotes, states
  "permanentEye", "eyeOverride", "eyeOverrideUntil", "tgEs",
  "setState", "setPermanentEmote", "triggerEmote", "setOutfit", "setDancing",
  "setUpdateHint", "showsUpdateHint",
  // Morph / mouth spring / gaze
  "morph", "slotHTarget", "slotH", "slotHVel", "lookX", "lookY",
  "animateMorph", "resetMorph",
  // Interactions
  "blink", "squash", "gulp", "slap", "greet",
  // Frame loop
  "busy", "update", "applyDance", "draw",
];

test("the factory returns the KAI renderer, still backed by the engine", () => {
  const character = createCharacter();
  assert.ok(character instanceof KaiCharacter);
  assert.ok(character instanceof BotEngine);
});

test("every member used by the seven call sites is present", () => {
  const character = createCharacter();
  for (const name of CONTRACT) assert.ok(name in character, `missing ${name}`);
});

test("the character can be driven through the existing states and emotes", () => {
  const character = createCharacter();
  character.isMini = true;
  character.setState("thinking", true);
  character.triggerEmote("happy");
  character.setOutfit("none", false);
  character.setDancing(true);
  character.update(1 / 60);
  assert.equal(typeof character.busy, "boolean");
});
