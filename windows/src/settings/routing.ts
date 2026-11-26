// Settings → Chat → Model routing. Off by default: every task uses the chat's
// provider/model. On: each task can override them. The Decisions list shows what
// was actually chosen on recent turns, newest first, with the reason.

import { Bridge } from "../core/bridge";
import { h } from "../views/dom";
import { t } from "../i18n/i18n";
import { EMPTY_RULE, ROUTING_TASKS, TASK_LABELS, type RoutingDecision, type RoutingTask } from "../core/routing";
import type { Settings } from "../core/state";

export interface RoutingHost {
  settings: Settings;
  toggle(on: boolean, onChange: (v: boolean) => void): HTMLElement;
  save(): void;
}

export function routingSection(host: RoutingHost): HTMLElement {
  const s = host.settings;
  const enabled = !!s.routingEnabled;
  const enableSwitch = host.toggle(enabled, (on) => {
    s.routingEnabled = on;
    host.save();
    body.style.display = on ? "" : "none";
    void load();
  });

  const ruleInputs = new Map<RoutingTask, { provider: HTMLInputElement; model: HTMLInputElement }>();
  const rulesBody = h("div", { style: "display:flex;flex-direction:column;gap:8px" });
  for (const task of ROUTING_TASKS) {
    const rule = s.routing?.[task] ?? EMPTY_RULE;
    const provider = h("input", {
      type: "text", value: rule.provider ?? "", placeholder: t("your chat choice"),
      autocomplete: "off", spellcheck: "false", style: "flex:1 1 auto;min-width:0",
    }) as HTMLInputElement;
    const model = h("input", {
      type: "text", value: rule.model ?? "", placeholder: t("your chat choice"),
      autocomplete: "off", spellcheck: "false", style: "flex:1 1 auto;min-width:0",
    }) as HTMLInputElement;
    const commit = () => {
      const next = { provider: provider.value.trim(), model: model.value.trim() };
      s.routing = s.routing ?? {};
      if (!next.provider && !next.model) delete s.routing[task];
      else s.routing[task] = next;
      host.save();
    };
    provider.addEventListener("change", commit);
    model.addEventListener("change", commit);
    ruleInputs.set(task, { provider, model });
    rulesBody.append(
      h("div", { class: "row", style: "gap:8px" },
        h("label", { text: TASK_LABELS[task], style: "flex:0 0 92px" }),
        provider, model,
      ),
    );
  }

  const decisionsBody = h("div", { style: "display:flex;flex-direction:column;gap:4px" });
  const clearBtn = h("button", { text: t("Clear"), onclick: () => void Bridge.routingClear().then(() => load()) });

  async function load() {
    if (!enabled && !host.settings.routingEnabled) {
      decisionsBody.replaceChildren();
      return;
    }
    const rows = (await Bridge.routingDecisions()) ?? [];
    decisionsBody.replaceChildren(...rows.slice(0, 30).map((d: RoutingDecision) =>
      h("div", { class: "row", style: "gap:8px;font-size:12px" },
        h("span", { style: "flex:0 0 70px", text: d.taskLabel }),
        h("span", { style: "flex:0 0 110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: `${d.provider} / ${d.model}` }),
        h("span", { class: "hint", style: "flex:1 1 auto", text: d.reason }),
      ),
    ));
  }
  void load();

  const body = h("div", { style: "display:flex;flex-direction:column;gap:10px" },
    h("div", { class: "hint", text: t("Leave a field empty to keep the provider and model picked in the chat. Routing chooses between models you already have set up; it adds no new key or service.") }),
    rulesBody,
    h("div", { class: "subhead", text: t("Recent decisions") }),
    decisionsBody,
    h("div", { class: "row" }, clearBtn),
  );
  body.style.display = enabled ? "" : "none";

  return h("section", {},
    h("h2", {}, h("span", { text: t("Model routing") })),
    h("div", { class: "row" }, h("label", { text: t("Route tasks to different models") }), enableSwitch),
    body,
  );
}
