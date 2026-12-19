import { defineControlUiPlugin, type ControlUiView } from "openclaw/plugin-sdk/control-ui";
import { blank, risks, stages, type Agent, type Registry } from "./types.js";
import { csv, includes, review, schedules, selectRows, type Focus, type Sort, type Filters } from "./view.js";
import { button, date, el, icon, monogram, rating, select, type Icon } from "./dom.js";
import { openPassport } from "./passport.js";
import "./control-ui.css";

const pageSize = 10;
const metrics: [Focus, string, Icon][] = [
  ["all", "All agents", "team"],
  ["missing", "Missing owner", "missing"],
  ["risk", "High or critical", "shield"],
  ["overdue", "Overdue reviews", "calendar"],
];
const columns: [Sort, string][] = [
  ["name", "Agent"],
  ["owner", "Business owner"],
  ["lifecycle", "Lifecycle"],
  ["risk", "Risk"],
  ["nextReview", "Next review"],
];

const mount: ControlUiView = (container, context) => {
  let registry: Registry | undefined;
  let rows: Agent[] = [];
  let page = 0;
  let pending = false;
  let connected = context.host.connection.connected;
  let generation = 0;
  const filters: Filters = {
    focus: "all",
    query: "",
    risk: "",
    lifecycle: "",
    schedule: "",
    sort: "name",
    descending: false,
  };
  const root = el("section", "ap-root");
  root.setAttribute("aria-label", "Agent Passport");
  const sync = button("Refresh", "refresh");
  const download = button("Export CSV", "download", "primary");
  const status = el("div", "ap-status");
  status.setAttribute("role", "status");
  const source = el("div", "ap-source");
  const head = el(
    "div",
    "ap-head",
    el("div", "ap-logo"),
    el("div", "ap-expand", el("h1", "", "Agent Passport"), source),
    el("div", "ap-actions", sync, download),
  );
  const metricsBar = el("div", "ap-metrics");
  const cards = metrics.map(([key, name, glyph]) => {
    const value = el("strong");
    const detail = el("span", "ap-detail");
    const card = el(
      "button",
      "ap-metric m-" + key,
      el("span", "ap-label", icon(glyph, 18), name),
      value,
      detail,
    );
    card.type = "button";
    card.onclick = () => {
      filters.focus = filters.focus === key ? "all" : key;
      resetFilters(false);
    };
    metricsBar.append(card);
    return { key, card, value, detail };
  });
  const count = el("span", "ap-count");
  count.setAttribute("role", "status");
  const search = el("input");
  search.type = "search";
  search.placeholder = "Search agents, owners, systems…";
  search.setAttribute("aria-label", "Search agents, owners, systems and IDs");
  const stage = select("Lifecycle", stages, "All stages");
  const risk = select("Risk", risks, "All risks");
  const schedule = select("Review schedule", schedules, "All reviews");
  const reset = button("Clear filters", "close", "link");
  const bar = el("div", "ap-bar", el("h2", "", "Agent register"), count, reset);
  const tools = el(
    "div",
    "ap-tools",
    el("label", "ap-search", icon("search", 18), search),
    stage,
    risk,
    schedule,
  );
  const table = el("table");
  table.setAttribute("aria-label", "Agent register");
  const header = table.createTHead().insertRow();
  const headings = columns.map(([key, label]) => {
    const th = el("th");
    th.scope = "col";
    const btn = button(label, undefined, "sort");
    btn.onclick = () => {
      filters.descending = filters.sort === key ? !filters.descending : key === "risk";
      filters.sort = key;
      page = 0;
      render();
    };
    th.append(btn);
    header.append(th);
    return { key, label, th, btn };
  });
  const tbody = table.createTBody();
  const empty = el("div", "ap-empty");
  const back = button("Previous page", "left", "small", true);
  const next = button("Next page", "right", "small", true);
  const range = el("span");
  const pager = el("div", "ap-pager", range, back, next);
  const foot = el("div", "ap-bottom", el("span", "ap-expand", "Review dates in UTC"), pager);
  const register = el("div", "ap-register", bar, tools, table, empty, foot);
  const dialog = el("dialog", "ap-drawer");
  const main = el("div", "ap-main", metricsBar, register);
  const splash = el("div", "ap-empty");
  const panel = el("div", "ap-panel", head, status, splash, main, dialog);
  root.append(panel);
  container.replaceChildren(root);

  function resetFilters(all = true) {
    if (all) filters.focus = "all";
    search.value = stage.value = risk.value = schedule.value = "";
    filter();
  }
  function filter() {
    page = 0;
    Object.assign(filters, {
      query: search.value,
      lifecycle: stage.value,
      risk: risk.value,
      schedule: schedule.value,
    });
    render();
  }
  search.oninput = filter;
  stage.onchange = risk.onchange = schedule.onchange = filter;
  reset.onclick = () => {
    resetFilters();
    search.focus();
  };
  next.onclick = () => {
    page++;
    render();
  };
  back.onclick = () => {
    page--;
    render();
  };
  download.onclick = () => {
    if (!registry || !rows.length || pending) return;
    const file = new Blob(["\uFEFF", csv(registry, rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = el("a");
    link.href = url;
    link.download = "agent-passport-" + registry.checkedAt.slice(0, 10) + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status.textContent = "Export prepared for " + rows.length + " matching agents. Store the file securely.";
  };

  function tableRow(agent: Agent, data: Registry) {
    const tr = tbody.insertRow();
    const p = agent.passport ?? blank;
    const identity = el(
      "button",
      "ap-identity",
      monogram(agent),
      el("span", "ap-name", el("strong", "", agent.name), el("small", "", agent.id)),
    );
    identity.type = "button";
    identity.title = agent.name + " · " + agent.id;
    identity.setAttribute("aria-label", "Open " + agent.name + " passport");
    const first = el("th", "", identity);
    first.scope = "row";
    tr.append(first);
    const owner = tr.insertCell();
    owner.append(p.owner || el("span", "ap-warn", icon("missing", 15), "Unassigned"));
    tr.insertCell().append(el("span", "ap-stage s-" + p.lifecycle, p.lifecycle));
    tr.insertCell().append(rating(p.risk));
    const reviewCell = tr.insertCell();
    const schedule = review(p.nextReview, data.checkedAt.slice(0, 10));
    const due = el("span", "ap-due " + schedule.split(" ")[0], date(p.nextReview));
    if (schedule === "Overdue" || schedule === "Due soon") due.append(el("small", "", schedule));
    reviewCell.append(due, icon("right", 16));
    tr.onclick = () => {
      if (pending || !registry || dialog.open) return;
      identity.focus({ preventScroll: true });
      dialog.onclose = () => {
        dialog.replaceChildren();
        const current = Array.from(tbody.querySelectorAll("button")).find((b) => b.title === identity.title);
        (current ?? search).focus({ preventScroll: true });
      };
      openPassport(dialog, agent, data.checkedAt.slice(0, 10), data.namespace, (fields) =>
        request({
          sourceKey: data.sourceKey,
          id: agent.id,
          version: agent.passport?.version ?? null,
          fields,
        }),
      );
    };
  }

  function render() {
    sync.disabled = !connected || pending;
    sync.classList.toggle("busy", pending);
    main.hidden = !registry;
    splash.hidden = !!registry;
    download.disabled = true;
    if (!registry) {
      rows = [];
      tbody.replaceChildren();
      source.textContent = "Agent inventory & governance";
      splash.replaceChildren(
        icon("passport", 32),
        el(
          "strong",
          "",
          pending ? "Loading inventory…" : connected ? "Inventory unavailable" : "Waiting for the Gateway",
        ),
      );
      return;
    }
    const data = registry;
    const today = data.checkedAt.slice(0, 10);
    const time = new Date(data.checkedAt).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const name = data.source === "Enterprise" ? "OpenClaw Enterprise" : "OpenClaw Gateway";
    const origin = el("span", "ap-origin", name);
    origin.title = data.namespace || "This Gateway";
    source.replaceChildren(origin, el("span", "", "Checked " + time));
    if (data.namespace) source.append(el("code", "ap-namespace", data.namespace));
    const total = data.agents.length;
    const owned = data.agents.filter((a) => a.passport?.owner).length;
    const critical = data.agents.filter((a) => a.passport?.risk === "Critical").length;
    const dueSoon = data.agents.filter(
      (a) => review(a.passport?.nextReview || "", today) === "Due soon",
    ).length;
    const detail = {
      all: data.agents.filter((a) => a.passport?.lifecycle === "Production").length + " in production",
      missing: total ? Math.floor((100 * owned) / total) + "% assigned" : "No agents",
      risk: critical + " critical",
      overdue: dueSoon + " due in 30 days",
    };
    for (const item of cards) {
      item.card.setAttribute("aria-pressed", String(filters.focus === item.key));
      item.value.textContent = String(data.agents.filter((a) => includes(a, item.key, today)).length);
      item.detail.textContent = detail[item.key];
    }
    reset.hidden = !(
      filters.query ||
      filters.schedule ||
      filters.risk ||
      filters.lifecycle ||
      filters.focus !== "all"
    );
    for (const { key, label, th, btn } of headings) {
      const active = filters.sort === key;
      if (active) th.setAttribute("aria-sort", filters.descending ? "descending" : "ascending");
      else th.removeAttribute("aria-sort");
      btn.replaceChildren(label);
      if (active) btn.append(icon(filters.descending ? "down" : "up", 14));
    }
    rows = selectRows(data.agents, filters, today);
    count.textContent = rows.length === total ? String(total) : rows.length + " of " + total;
    download.disabled = pending || !rows.length;
    download.title = "Export all " + rows.length + " matching passports";
    page = Math.max(0, Math.min(page, Math.ceil(rows.length / pageSize) - 1));
    const start = page * pageSize;
    tbody.replaceChildren();
    rows.slice(start, start + pageSize).forEach((a) => tableRow(a, data));
    table.hidden = foot.hidden = !rows.length;
    empty.hidden = !!rows.length;
    if (!rows.length)
      empty.replaceChildren(
        icon(total ? "search" : "folder", 28),
        el("strong", "", total ? "No matching agents" : "No agents are visible"),
        el(
          "span",
          "",
          total
            ? "Clear filters or try a different search."
            : data.source === "Enterprise"
              ? "Check the namespace and read permissions for the service key."
              : "Configure an agent on this Gateway, then refresh.",
        ),
      );
    range.textContent = start + 1 + "–" + Math.min(start + pageSize, rows.length) + " of " + rows.length;
    back.disabled = !page;
    next.disabled = start + pageSize >= rows.length;
  }

  async function request(save?: Record<string, unknown>): Promise<string | undefined> {
    if (pending || !connected || context.signal.aborted) return "Refresh and try again.";
    pending = true;
    const seq = ++generation;
    status.classList.remove("failure");
    status.textContent = registry && !save ? "Refreshing inventory…" : "";
    render();
    let message: string | undefined;
    try {
      const result = await context.host.request<Registry | { error: string }>(
        save ? "agent-passport.save" : "agent-passport.list",
        save ?? {},
      );
      if (context.signal.aborted || seq !== generation) return "Gateway session changed.";
      if ("error" in result) message = result.error;
      else {
        registry = result;
        status.textContent = save ? "Passport saved." : "";
      }
    } catch {
      message = "Request failed. Check the connection and Gateway administrator access, then refresh.";
    } finally {
      if (seq === generation && !context.signal.aborted) {
        pending = false;
        if (message && !save) {
          registry = undefined;
          status.textContent = message;
          status.classList.add("failure");
        }
        render();
      }
    }
    return message;
  }
  sync.onclick = () => void request();
  const unsubscribe = context.host.subscribe(() => {
    if (connected === context.host.connection.connected) return;
    connected = context.host.connection.connected;
    if (connected) void request();
    else {
      generation++;
      pending = false;
      registry = undefined;
      dialog.close();
      dialog.replaceChildren();
      status.textContent = "Gateway disconnected. Reconnect to reload the inventory.";
      resetFilters();
    }
  });
  render();
  void request();
  return {
    dispose() {
      generation++;
      unsubscribe();
      dialog.close();
      root.remove();
    },
  };
};

export default defineControlUiPlugin({
  id: "agent-passport",
  activate(host) {
    const page = host.ui.registerPage({ id: "register", label: "Agent Passport", mount });
    const navigation = host.ui.registerNavigation({
      id: "register",
      label: "Agent Passport",
      page: { id: "register" },
      icon: "users",
    });
    return () => {
      navigation();
      page();
    };
  },
});
