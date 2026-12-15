import type { Href } from "expo-router";
import type { IconName } from "~/lib/icons/LucideIcon";

/**
 * The one list of every screen in the app. Stack titles (app/_layout.tsx), the tab bar
 * (app/(tabs)/_layout.tsx), screen names and breadcrumbs for Log a Bug / "Ask about this"
 * (lib/bm/diagnostics.ts), the back arrow, inbox routing and the validation of links stored in
 * reminders and favours all read from here. Navigate with `R.<screen>` or `to(R.<screen>, params)`
 * rather than typing paths by hand.
 */
export const R = {
  root: "/",
  home: "/home",
  habits: "/habits",
  tasks: "/tasks",
  rewards: "/rewards",
  punishments: "/punishments",
  history: "/history",
  settings: "/settings",
  auth: "/auth",
  setup: "/setup",
  partner: "/partner",
  editor: "/editor",
  notes: "/notes",
  journal: "/journal",
  fantasy: "/fantasy",
  positions: "/positions",
  circleChat: "/circle-chat",
  calendar: "/calendar",
  notifyPartner: "/notify-partner",
  alerts: "/alerts",
  permission: "/permission",
  live: "/live",
  toyControl: "/toy-control",
  partnerNow: "/partner-now",
  focus: "/focus",
  getPregnant: "/get-pregnant",
  media: "/media",
  notifications: "/notifications",
  profile: "/profile",
  contraception: "/contraception",
  partnerProfile: "/partner-profile",
  body: "/body",
  partnerBody: "/partner-body",
  host: "/host",
  desire: "/desire",
  partnerDesire: "/partner-desire",
  preferences: "/preferences",
  sentryMode: "/sentry-mode",
  aiConnections: "/ai-connections",
  oauthConsent: "/oauth/consent",
  updates: "/updates",
  account: "/account",
  us: "/us",
  tonight: "/tonight",
  reminders: "/reminders",
  favours: "/favours",
  taskMenu: "/task-menu",
  bugs: "/bugs",
  house: "/house",
  questions: "/questions",
  approvals: "/approvals",
  systemLog: "/system-log",
  albums: "/albums",
  familyPlanning: "/family-planning",
  babyNames: "/baby-names",
  advice: "/advice",
  library: "/library",
  dateNight: "/date-night",
  strangerChat: "/stranger-chat",
  coupleExperience: "/experience",
  voiceLabs: "/voice-labs",
  backups: "/backups",
  accountability: "/accountability",
  appCentre: "/app-centre",
  brazenverse: "/brazenverse",
  petWorld: "/pet-world",
} as const;

export type RoutePath = (typeof R)[keyof typeof R];

export type RouteInfo = {
  path: RoutePath;
  /** Human-friendly name: stack title, Log a Bug screen name, breadcrumb part. */
  title: string;
  /** Where the screen lives, for breadcrumbs ("Lair › Check in"). */
  parent?: RoutePath;
  /**
   * Bottom tab (in tab-bar order). `label` overrides the tab-bar label; `hidden` keeps the screen
   * in the tab navigator without a tab button (it gets a back arrow).
   */
  tab?: { icon: IconName; label?: string; hidden?: boolean };
  /** Entry screens without a back arrow. */
  entry?: boolean;
};

export const ROUTES: RouteInfo[] = [
  { path: R.root, title: "Lair", entry: true },
  { path: R.home, title: "Lair", tab: { icon: "Flame" } },
  { path: R.habits, title: "Good Girl", tab: { icon: "Sparkles" } },
  { path: R.tasks, title: "Tasks", tab: { icon: "ListTodo" } },
  // Rewards remain a hidden destination; Penance is promoted to a first-class tab.
  { path: R.rewards, title: "Rewards", parent: R.tasks, tab: { icon: "Gift", hidden: true } },
  { path: R.punishments, title: "Penance", tab: { icon: "Gavel", label: "Penance" } },
  { path: R.history, title: "Diary", tab: { icon: "BookHeart" } },
  { path: R.settings, title: "Us", tab: { icon: "HeartHandshake" } },
  { path: R.auth, title: "Welcome", entry: true },
  { path: R.setup, title: "Relationship setup", entry: true },
  { path: R.partner, title: "Partner connection", parent: R.settings },
  { path: R.editor, title: "Write the rules" },
  { path: R.notes, title: "Love notes", parent: R.home },
  { path: R.journal, title: "Experiences", parent: R.home },
  { path: R.fantasy, title: "Fantasy journal", parent: R.home },
  { path: R.positions, title: "The Circle", parent: R.settings },
  { path: R.circleChat, title: "Pillow talk", parent: R.positions },
  { path: R.calendar, title: "Calendar", parent: R.home },
  { path: R.notifyPartner, title: "Notify partner", parent: R.home },
  { path: R.alerts, title: "Notify partner", parent: R.home },
  { path: R.permission, title: "Permission", parent: R.home },
  { path: R.live, title: "Live", parent: R.home },
  { path: R.toyControl, title: "Toy Control", parent: R.live },
  { path: R.partnerNow, title: "Check in", parent: R.home },
  { path: R.focus, title: "Focus", parent: R.home },
  { path: R.getPregnant, title: "Get Pregnant", parent: R.home },
  { path: R.media, title: "Our media", parent: R.home },
  { path: R.notifications, title: "Inbox", parent: R.home },
  { path: R.profile, title: "Profile", parent: R.settings },
  { path: R.contraception, title: "Contraception", parent: R.home },
  { path: R.partnerProfile, title: "Partner’s profile", parent: R.settings },
  { path: R.body, title: "Body list", parent: R.settings },
  { path: R.partnerBody, title: "Partner’s body list", parent: R.settings },
  { path: R.host, title: "Scott" },
  { path: R.desire, title: "What I crave", parent: R.settings },
  { path: R.partnerDesire, title: "What they crave", parent: R.settings },
  { path: R.preferences, title: "Preferences", parent: R.settings },
  { path: R.sentryMode, title: "Sentry Mode", parent: R.preferences },
  { path: R.aiConnections, title: "AI connections", parent: R.preferences },
  { path: R.oauthConsent, title: "Connect an AI app", entry: true },
  { path: R.updates, title: "What's new", parent: R.preferences },
  { path: R.account, title: "Account & security", parent: R.settings },
  { path: R.us, title: "Us" },
  { path: R.tonight, title: "Tonight", parent: R.home },
  { path: R.reminders, title: "Daily reminders", parent: R.home },
  { path: R.favours, title: "Good Boy Duties", parent: R.home },
  { path: R.taskMenu, title: "Task menu", parent: R.habits },
  { path: R.bugs, title: "Bug log", parent: R.settings },
  { path: R.house, title: "House rules", parent: R.settings },
  { path: R.questions, title: "Questions" },
  { path: R.approvals, title: "Needs you", parent: R.home },
  { path: R.systemLog, title: "System log", parent: R.settings },
  { path: R.albums, title: "Photos", parent: R.media },
  { path: R.familyPlanning, title: "Family planning", parent: R.settings },
  { path: R.babyNames, title: "Baby name picker", parent: R.familyPlanning },
  { path: R.advice, title: "Relationship advice", parent: R.settings },
  { path: R.library, title: "BDSM library", parent: R.settings },
  { path: R.dateNight, title: "Date night", parent: R.settings },
  { path: R.strangerChat, title: "Chat with a stranger", parent: R.settings },
  { path: R.coupleExperience, title: "Live Play & controls", parent: R.settings },
  { path: R.voiceLabs, title: "Voice Labs", parent: R.settings },
  { path: R.backups, title: "Safety copies", parent: R.settings },
  { path: R.accountability, title: "Accountability", parent: R.home },
  { path: R.appCentre, title: "App centre", parent: R.home },
  { path: R.brazenverse, title: "Brazenverse", parent: R.home },
  { path: R.petWorld, title: "Our Little World", parent: R.home },
];

const BY_PATH = new Map<string, RouteInfo>(ROUTES.map((r) => [r.path, r]));

/** The bottom tabs, in order, with their expo-router screen names. */
export const TABS = ROUTES.filter((r) => r.tab).map((r) => ({
  name: r.path.slice(1),
  title: r.tab!.label ?? r.title,
  icon: r.tab!.icon,
  hidden: !!r.tab!.hidden,
}));

/** Stack screens declared in app/_layout.tsx (everything that isn't a tab or the index). */
export const STACK_SCREENS = ROUTES.filter((r) => !r.tab && r.path !== R.root).map((r) => ({
  name: r.path.slice(1),
  title: r.title,
}));

/** Visible tabs and entry screens: no back arrow, roomier top padding. */
export const ROOT_PATHS = new Set<string>(
  ROUTES.filter((r) => (r.tab && !r.tab.hidden) || r.entry).map((r) => r.path),
);

export const routeInfo = (path: string) => BY_PATH.get(path);

/** `pathTo(R.habits, { filter: "Today" })` → "/habits?filter=Today" (plain string, e.g. for stored links). */
export function pathTo(path: RoutePath, params?: Record<string, string>): string {
  const query = Object.entries(params ?? {})
    .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
    .join("&");
  return query ? path + "?" + query : path;
}

/** `to(R.habits, { filter: "Today" })`: the same as a navigation target. */
export const to = (path: RoutePath, params?: Record<string, string>) => pathTo(path, params) as Href;

/** A link stored as data (reminders, favours) that points at a real screen. */
export function isAppLink(link: unknown): link is string {
  if (typeof link !== "string" || !link.startsWith("/") || link.length > 120) return false;
  return BY_PATH.has(link.split(/[?#]/)[0]);
}

/** Where an inbox item (bm_notifications.item_type) opens. Unknown (future) types go Home rather than somewhere wrong. */
export function inboxRoute(type: string, awaitingReview: boolean, itemId?: string | null): Href {
  switch (type) {
    case "library":
      return itemId ? to(R.library, { entry: itemId }) : R.library;
    case "partner_alert":
      return R.alerts;
    case "stranger_chat":
      return R.strangerChat;
    case "journal_recap":
      return to(R.history, { section: "fantasies", tab: "fantasies" });
    case "journal_note":
      return to(R.history, { section: "fantasies", tab: "notes" });
    case "journal":
    case "journal_entry":
      return to(R.history, { section: "fantasies", tab: "fantasies" });
    case "live_session":
      return R.live;
    case "permission":
      return R.alerts;
    case "contraception":
      return R.contraception;
    // Switched couples: period heads-ups and pregnancy tests live in Family planning (contract B6).
    case "cycle":
    case "pregnancy_test":
      return R.familyPlanning;
    case "pregnancy":
      return R.getPregnant;
    // Baby names: new names, matches, decided names and notes. Some items gather several names
    // under one id; the screen opens a name only when the id is one.
    case "baby_name":
      return to(R.familyPlanning, itemId ? { tab: "names", name: itemId } : { tab: "names" });
    case "habit":
      return awaitingReview ? to(R.habits, { filter: "Awaiting review" }) : R.habits;
    case "reward":
      return R.rewards;
    // Requests for a new reward: Needs you opens whatever still waits on the viewer.
    case "reward_proposal":
      return R.approvals;
    case "punishment":
      return R.punishments;
    // "Going to do it now": the Inbox has its Yes / Not now.
    case "initiate":
      return R.notifications;
    case "quote":
      return R.questions;
    case "house_rule":
      return R.house;
    case "us":
      return R.us;
    case "bug":
      return R.bugs;
    case "points":
      return to(R.systemLog, { category: "points" });
    case "reminder":
      return R.reminders;
    case "favour":
      return R.favours;
    case "position":
      return R.positions;
    default:
      return R.home;
  }
}
