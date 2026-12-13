// Exercise HomeScreen with independent query states. The mock renderer records
// component props, including the content supplied to the configurable dashboard.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const retries = [];
const data = {
  tasks: { habits: [], occurrences: [], punishments: [], completions: [] },
  needs: { needs: [], notes: [] },
  balances: { balances: { wife: { points: 0 } } },
  unread: { unread: [] },
  petitions: { petitions: [] },
};
const relationship = { role: "wife", partner_joined: true };
const profile = { ui_mode: "original" };
const asks = { data: [], refetch: () => retries.push("threads") };
const reminders = { loaded: true, rows: [], ctx: {}, retry: () => retries.push("reminders") };
const noop = () => {};
const react = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  Fragment: "Fragment",
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useEffect: noop,
  useRef: (current) => ({ current }),
  useState: (value) => [value, noop],
};
const hooks = {
  useBM: () => ({ relationship, profile, session: { user: { id: "member" } } }),
  useCoupleIds: () => ({ wifeId: "w", husbandId: "h" }),
  useData: (key) => ({ ready: true, error: "", retry: () => retries.push(key), ...data[key] }),
  useReminders: () => reminders,
  useThreads: () => asks,
  todayList: () => [],
  useLocalSearchParams: () => ({}),
  useFocusEffect: noop,
  useAction: () => ({}),
  usePersona: () => ({ persona: "bot" }),
  PERSONAS: { bot: { name: "Test" } },
  useDesire: () => ({}),
  wifeTitle: () => "W",
  husbandTitle: () => "H",
  dayKey: () => "today",
  openQuestions: () => 0,
  reviewOf: () => "pending",
  isThreadNotice: () => false,
  R: {},
  to: noop,
};
const modules = new Proxy(hooks, { get: (obj, key) => obj[key] ?? key });
const home = {};
const code = ts.transpileModule(fs.readFileSync("components/bm/home.tsx", "utf8"), {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React,
  },
}).outputText;
vm.runInNewContext(code, {
  exports: home,
  require: (name) => (name === "react" ? { ...react, default: react } : modules),
});

function render() {
  const nodes = [],
    words = [];
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node === "string") words.push(node);
    if (!node || typeof node !== "object") return;
    nodes.push(node);
    if (node.type === "LairWidgets") node.props.widgets.forEach((widget) => visit(widget.content));
    visit(node.children);
  }
  visit(home.HomeScreen());
  return {
    has: (type) => nodes.some((n) => n.type === type),
    title: (name) => nodes.some((n) => n.props.title === name),
    balance: nodes.find((n) => n.props.accessibilityLabel?.includes("balance"))?.props
      .accessibilityLabel,
    retry: (error) =>
      nodes.find((n) => n.type === "Loading" && n.props.error === error).props.onRetry(),
    text: words.join(" "),
  };
}

async function run() {
  data.balances.ready = false;
  reminders.loaded = false;
  reminders.error = "Reminder failure";
  let view = render();
  assert.ok(view.title("Start something together") && view.title("In the moment"));
  assert.match(view.balance, /loading/);
  assert.doesNotMatch(view.text, /Pick your reminders/);
  await view.retry("Reminder failure");
  assert.deepEqual(retries, ["reminders"]);
  reminders.loaded = true;
  reminders.error = "";
  data.balances.ready = true;
  asks.data = undefined;
  view = render();
  assert.match(view.balance, /0 points/);
  assert.match(view.text, /Pick your reminders/);
  assert.doesNotMatch(view.text, /Nothing waiting/);
  asks.isError = true;
  await render().retry("Your requests could not load.");
  assert.deepEqual(retries, ["reminders", "threads"]);
  asks.data = [];
  asks.isError = false;
  assert.match(render().text, /Nothing waiting/);

  profile.ui_mode = "arcade";
  data.tasks.ready = false;
  data.tasks.error = "Task failure";
  view = render();
  assert.ok(view.title("Quick access") && view.title("Choose your next quest"));
  assert.doesNotMatch(view.text, /All caught up/);
  assert.match(view.text, /On your board … active tasks/);
  await view.retry("Task failure");
  assert.deepEqual(retries, ["reminders", "threads", "tasks"]);
  data.tasks.ready = true;
  data.tasks.error = "";
  assert.match(render().text, /All caught up/);
  relationship.role = "husband";
  data.tasks.occurrences = [{ id: "pending", assigned_to: "w", completed_at: "today" }];
  data.needs.ready = false;
  assert.equal(render().has("ReviewCard"), false);
  data.needs.ready = true;
  reminders.loaded = false;
  assert.equal(render().has("ReviewCard"), true);
  relationship.partner_joined = false;
  view = render();
  assert.ok(view.has("PartnerCode") && !view.has("ReviewCard"));
  console.log("Independent Home loading, empty states, balance labels and retries passed.");
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
