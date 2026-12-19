import { blank, stages, classifications, risks, type Agent, type PassportFields } from "./types.js";
import { button, date, el, monogram, rating, select } from "./dom.js";
import { review } from "./view.js";

function pair(name: string, value?: string | HTMLElement) {
  return el("div", "ap-pair", el("dt", "", name), el("dd", value ? "" : "ap-muted", value || "Not recorded"));
}

function section(title: string, ...rows: HTMLElement[]) {
  return el("section", "ap-section", el("h3", "", title), el("dl", "", ...rows));
}

function field(
  label: string,
  name: keyof PassportFields,
  values: PassportFields,
  options?: readonly string[],
) {
  const wide = ["purpose", "systems", "approval"].includes(name);
  const input = options ? select(label, options) : wide ? el("textarea") : el("input");
  input.name = name;
  if (input instanceof HTMLTextAreaElement) {
    input.rows = 2;
    input.maxLength = 500;
  } else if (input instanceof HTMLInputElement) {
    if (name === "lastReview" || name === "nextReview") {
      input.type = "date";
      if (name === "lastReview") input.max = new Date().toISOString().slice(0, 10);
    } else input.maxLength = 120;
  }
  input.value = values[name];
  return el("label", wide ? "wide" : "", label, input);
}

export function openPassport(
  dialog: HTMLDialogElement,
  row: Agent,
  today: string,
  namespace: string | undefined,
  save: (fields: PassportFields) => Promise<string | undefined>,
) {
  const p = row.passport ?? blank;
  let busy = false;
  let dirty = false;
  const close = button("Close passport", "close", "plain", true);
  const head = el(
    "div",
    "ap-drawer-head",
    monogram(row),
    el("div", "ap-expand", el("h2", "", row.name), el("code", "", row.id)),
    close,
  );
  const body = el("div", "ap-content");
  const foot = el("div", "ap-footer");
  const feedback = el("div", "ap-error");
  feedback.setAttribute("role", "alert");
  const discard = button("Discard edits");
  const keep = button("Keep editing", undefined, "primary");
  const confirm = el("div", "ap-confirm", el("span", "", "Discard unsaved changes?"), keep, discard);
  confirm.hidden = true;
  keep.onclick = () => {
    confirm.hidden = true;
    close.focus();
  };
  function leave(action: () => void) {
    if (busy) return;
    if (!dirty) return action();
    discard.onclick = () => {
      dirty = false;
      confirm.hidden = true;
      action();
    };
    confirm.hidden = false;
    keep.focus();
  }
  close.onclick = () => leave(() => dialog.close());
  dialog.oncancel = (e) => {
    e.preventDefault();
    close.click();
  };
  dialog.setAttribute("aria-label", "Passport for " + row.name);
  dialog.replaceChildren(head, confirm, body, feedback, foot);

  function show() {
    dialog.setAttribute("aria-label", "Passport for " + row.name);
    feedback.textContent = "";
    const edit = button("Edit passport", "edit", "primary");
    edit.onclick = editForm;
    const state = review(p.nextReview, today);
    const reviewLine = el(
      "div",
      "ap-due " + state.split(" ")[0],
      p.nextReview ? state + " · " + date(p.nextReview) : state,
    );
    const source = namespace
      ? [
          pair("Namespace", namespace),
          pair("Requested state", row.runtime),
          pair("Active revision ID", row.revision || "None reported"),
          pair("Selected plugins", row.plugins?.join(", ") || (row.plugins ? "None" : "Unavailable")),
        ]
      : [pair("Inventory state", row.runtime), pair("Configured model", row.model || "No explicit model")];
    body.replaceChildren(
      el(
        "p",
        "ap-lead",
        p.purpose || "Add the agent’s business purpose and assign the team responsible for it.",
      ),
      section(
        "Ownership",
        pair("Business owner", p.owner),
        pair("Technical owner", p.technicalOwner),
        pair("Lifecycle", p.lifecycle),
      ),
      section(
        "Risk & access",
        pair("Risk", rating(p.risk)),
        pair("Data classification", p.classification),
        pair("Connected systems", p.systems),
        pair("Human approval", p.approval),
      ),
      section(
        "Reviews",
        pair("Last review", p.lastReview ? date(p.lastReview) : ""),
        pair("Next review", reviewLine),
      ),
      section(namespace ? "Enterprise inventory" : "Gateway inventory", ...source),
      el(
        "p",
        "ap-muted",
        namespace
          ? "Requested state and selected plugins do not verify live availability."
          : "Inventory reflects the current Gateway roster.",
      ),
    );
    foot.replaceChildren(
      el(
        "small",
        "ap-muted ap-expand",
        row.passport ? "Updated " + new Date(row.passport.updatedAt).toLocaleString() : "No saved details",
      ),
      edit,
    );
    body.scrollTop = 0;
  }

  function editForm() {
    dialog.setAttribute("aria-label", "Edit passport for " + row.name);
    const form = el(
      "form",
      "ap-fields",
      field("Business owner", "owner", p),
      field("Technical owner", "technicalOwner", p),
      field("Business purpose", "purpose", p),
      field("Lifecycle", "lifecycle", p, stages),
      field("Risk", "risk", p, risks),
      field("Data classification", "classification", p, classifications),
      field("Connected systems", "systems", p),
      field("Human approval", "approval", p),
      field("Last review", "lastReview", p),
      field("Next review", "nextReview", p),
    );
    form.autocomplete = "off";
    form.oninput = () => {
      dirty = true;
      confirm.hidden = true;
      feedback.textContent = "";
    };
    const submit = button("Save passport", "check", "primary");
    const cancel = button("Cancel");
    const controls = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        "input,textarea,select",
      ),
    );
    cancel.onclick = () =>
      leave(() => {
        show();
        close.focus();
      });
    submit.onclick = () => form.requestSubmit();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      const fields = Object.fromEntries(new FormData(form)) as unknown as PassportFields;
      confirm.hidden = true;
      busy = true;
      for (const control of [close, cancel, submit, ...controls]) control.disabled = true;
      submit.textContent = "Saving…";
      feedback.textContent = "";
      const error = await save(fields);
      busy = false;
      if (!dialog.open) return;
      for (const control of [close, cancel, submit, ...controls]) control.disabled = false;
      submit.textContent = "Save passport";
      if (error) feedback.textContent = error;
      else dialog.close();
    };
    body.replaceChildren(
      el(
        "p",
        "ap-muted",
        "These notes are visible to Gateway administrators. Leave out credentials and personal data. Review dates use UTC.",
      ),
      form,
    );
    foot.replaceChildren(cancel, submit);
    body.scrollTop = 0;
    controls[0].focus();
  }
  show();
  dialog.showModal();
}
