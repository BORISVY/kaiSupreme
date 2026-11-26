// KAI's local converter card: six operations, native dialogs on click only,
// and a Run button that sends exactly the picked paths to Rust.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { Bridge } from "../src/core/bridge.ts";
import { installFakeDom } from "./fakedom.mjs";

installFakeDom();
const { buildConvert } = await import("../src/views/convert.ts");

const original = { pick: Bridge.kaiConvertPick, run: Bridge.kaiConvertRun, folder: Bridge.pickFolder };
const settle = () => new Promise((resolve) => setImmediate(resolve));

let picks;
let runs;
let view;

beforeEach(() => {
  picks = [];
  runs = [];
  Bridge.kaiConvertPick = async (kind, forTarget, source) => {
    picks.push([kind, forTarget, source]);
    return forTarget ? "C:\\out\\done.jpg" : "C:\\in\\scan.png";
  };
  Bridge.pickFolder = async (start) => {
    picks.push(["folder", start]);
    return "C:\\out\\pages";
  };
  Bridge.kaiConvertRun = async (kind, source, target) => {
    runs.push([kind, source, target]);
    return { output: target, count: 1 };
  };
  view = buildConvert();
});

afterEach(() => {
  Bridge.kaiConvertPick = original.pick;
  Bridge.kaiConvertRun = original.run;
  Bridge.pickFolder = original.folder;
});

const button = (label) => view.el.find("BUTTON").find((b) => b.textContent.includes(label));

test("the card lists every KAI conversion and starts with no file", () => {
  assert.equal(view.el.find("OPTION").length, 6);
  assert.ok(view.el.textContent.includes("Convert files"));
  assert.ok(view.el.textContent.includes("On this computer only"));
  assert.ok(view.el.textContent.includes("No file chosen"));
  assert.equal(button("Convert").disabled, true);
  assert.deepEqual(picks, [], "no dialog opens just by showing the card");
});

test("picking a source suggests the right name and enables Run", async () => {
  button("Choose a file…").fire("click");
  await settle();
  assert.deepEqual(picks[0].slice(0, 2), ["png-to-jpg", false]);
  assert.ok(view.el.textContent.includes("C:\\in\\scan.png"));
  assert.ok(view.el.textContent.includes("C:\\in\\scan.jpg"), "the suggested name has the new extension");
  assert.equal(button("Convert").disabled, false);
});

test("Run sends the chosen paths and shows where the file was saved", async () => {
  button("Choose a file…").fire("click");
  await settle();
  button("Save as…").fire("click");
  await settle();
  assert.deepEqual(picks[1], ["png-to-jpg", true, "C:\\in\\scan.png"]);
  button("Convert").fire("click");
  await settle();
  assert.deepEqual(runs[0], ["png-to-jpg", "C:\\in\\scan.png", "C:\\out\\done.jpg"]);
  assert.ok(view.el.textContent.includes("C:\\out\\done.jpg"));
});

test("splitting a PDF asks for a folder, not a save dialog", async () => {
  const select = view.el.querySelector(".convert-select");
  select.value = "split-pdf";
  select.fire("change");
  button("Choose a file…").fire("click");
  await settle();
  assert.deepEqual(picks[0].slice(0, 2), ["split-pdf", false]);
  button("Choose a folder…").fire("click");
  await settle();
  assert.deepEqual(picks[1], ["folder", "C:\\in\\"]);
  assert.ok(view.el.textContent.includes("C:\\out\\pages"));
});
