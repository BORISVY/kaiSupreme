// Opening KAI shows the little island. The big KAI window (where Settings
// lives) opens only from the button inside the island or the tray's explicit
// Settings item — never on launch, "Open KAI" or a second launch.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = (relative) => readFileSync(fileURLToPath(new URL(`../${relative}`, import.meta.url)), "utf8");

const lib = source("src-tauri/src/lib.rs");
const tray = source("src-tauri/src/tray.rs");
const main = source("src/main.ts");

test("the shared open action reaches the island, not the KAI window", () => {
  assert.match(lib, /pub fn open_kai\(app: &AppHandle\) \{[\s\S]*?emit_to\(island::WINDOW_LABEL, "tray", "open"\)/);
  assert.match(tray, /"open" => crate::open_kai\(app\)/);
  assert.match(lib, /None => open_kai\(app\)/);
  assert.doesNotMatch(tray, /"open" => crate::show_hub/);
});

test("the island unfolds on its own view when the open event arrives", () => {
  assert.match(main, /case "open":[\s\S]*?island\.alert\(State\.defaultView\(\)\)/);
});

test("launching KAI never opens the KAI window", () => {
  assert.doesNotMatch(lib, /show_hub\(&handle, None\)/);
  assert.match(lib, /The island is already shown above[\s\S]*?KAI window stays hidden/);
  // The tray's explicit Settings item and the island's button still can.
  assert.match(tray, /"settings" => crate::show_settings_window\(app\)/);
  assert.match(source("src/core/bridge.ts"), /openSettingsWindow: \(\) => call<void>\("open_settings_window"\)/);
});

test("the stale open-at-launch preference is gone from both sides", () => {
  assert.doesNotMatch(source("src-tauri/src/flow/store.rs"), /open_at_launch/);
  assert.doesNotMatch(source("src/core/flow.ts"), /openAtLaunch/);
  assert.doesNotMatch(source("src/hub/shell.ts"), /openAtLaunch/);
  assert.doesNotMatch(source("src/hub/pages/flowsettings.ts"), /openAtLaunch/);
  assert.doesNotMatch(source("src/hub/search.ts"), /flow\.app/);
});
