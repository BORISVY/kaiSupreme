// KAI's conversion card — a local tool, not a pill and not a chat action.
//
// Every file is read and written on this computer through Rust. The Windows
// Explorer dialogs open only on a click; this view starts no timer, polls
// nothing and keeps no copy of the file's contents.

import { h, svg } from "./dom";
import { ICONS } from "./icons";
import { Bridge } from "../core/bridge";
import { N_, t, tl } from "../i18n/i18n";
import type { ViewHost } from "./views";

interface Operation {
  id: string;
  label: string;
  source: string;
  target: string;
  folder?: boolean;
}

const OPERATIONS: Operation[] = [
  { id: "png-to-jpg", label: N_("PNG → JPEG"), source: ".png", target: ".jpg" },
  { id: "jpg-to-png", label: N_("JPEG → PNG"), source: ".jpg", target: ".png" },
  { id: "pdf-to-txt", label: N_("PDF → text"), source: ".pdf", target: ".txt" },
  { id: "split-pdf", label: N_("Split PDF"), source: ".pdf", target: "", folder: true },
  { id: "txt-to-md", label: N_("Text → Markdown"), source: ".txt", target: ".md" },
  { id: "md-to-txt", label: N_("Markdown → text"), source: ".md", target: ".txt" },
];

/** The same name Rust suggests in its save dialog, for the one-click path. */
function suggested(kind: Operation, source: string): string {
  const cut = source.replace(/\.[^.\\/]+$/, "");
  return kind.folder ? `${cut}-pages` : `${cut}${kind.target}`;
}

export function buildConvert(): ViewHost {
  let operation = OPERATIONS[0];
  let source = "";
  let target = "";

  const select = h(
    "select",
    { class: "convert-select", "aria-label": tl("Convert files"), onchange: () => {
      operation = OPERATIONS.find((o) => o.id === select.value) ?? OPERATIONS[0];
      source = "";
      target = "";
      draw();
    } },
    ...OPERATIONS.map((o) => h("option", { value: o.id, text: t(o.label) })),
  );

  const sourcePath = h("span", { class: "convert-path" });
  const targetPath = h("span", { class: "convert-path" });
  const sourceBtn = h(
    "button",
    { class: "convert-pick", type: "button", onclick: () => void pickSource() },
    h("span", { text: tl("Choose a file…") }),
  );
  const targetBtn = h(
    "button",
    { class: "convert-pick", type: "button", onclick: () => void pickTarget() },
    h("span", { text: tl("Save as…") }),
  );
  const run = h(
    "button",
    { class: "btn primary convert-run", type: "button", onclick: () => void convert() },
    svg(ICONS.arrowClockwise, 13, { stroke: 1.8 }),
    h("span", { text: tl("Convert") }),
  );
  const status = h("div", { class: "convert-status", role: "status" });

  const el = h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "card wash convert-card" },
      h("div", { class: "convert-head" },
        h("b", { text: tl("Convert files") }),
        h("span", { class: "convert-note", text: tl("On this computer only") }),
      ),
      h("div", { class: "convert-row" }, h("label", { text: tl("Conversion") }), select),
      h("div", { class: "convert-row" }, sourceBtn, sourcePath),
      h("div", { class: "convert-row" }, targetBtn, targetPath),
      h("div", { class: "convert-actions" }, run),
      status,
    ),
  );
  (el.querySelector(".card") as HTMLElement).style.setProperty("--wash", "rgba(56,189,248,0.45)");

  function draw() {
    sourcePath.textContent = source || t("No file chosen");
    targetPath.textContent = target || (source ? suggested(operation, source) : t("No file chosen"));
    targetBtn.firstChild!.textContent = operation.folder ? t("Choose a folder…") : t("Save as…");
    (run as HTMLButtonElement & { disabled: boolean }).disabled = !source;
  }

  async function pickSource() {
    status.textContent = "";
    try {
      const picked = await Bridge.kaiConvertPick(operation.id, false);
      if (!picked) return;
      source = picked;
      target = suggested(operation, source);
      draw();
    } catch (error) {
      status.textContent = String(error);
    }
  }

  async function pickTarget() {
    if (!source) {
      status.textContent = t("No file chosen");
      return;
    }
    status.textContent = "";
    try {
      const picked = operation.folder
        ? await Bridge.pickFolder(source.replace(/[^\\/]+$/, ""))
        : await Bridge.kaiConvertPick(operation.id, true, source);
      if (!picked) return;
      target = picked;
      draw();
    } catch (error) {
      status.textContent = String(error);
    }
  }

  async function convert() {
    if (!source) return;
    status.textContent = "";
    const button = run as HTMLButtonElement & { disabled: boolean };
    button.disabled = true;
    try {
      const result = await Bridge.kaiConvertRun(operation.id, source, target || suggested(operation, source));
      if (!result) {
        status.textContent = t("Conversion failed");
        return;
      }
      status.textContent = t("Saved as {name}", { name: result.output });
      target = result.output;
      draw();
    } catch (error) {
      status.textContent = String(error);
    } finally {
      button.disabled = !source;
    }
  }

  draw();
  return {
    el,
    sync() {},
  };
}
