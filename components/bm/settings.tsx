import {WidgetDeck} from "./lair-widgets";
import {PerformancePanel} from "./performance-panel";
import {OfflinePanel} from "./offline-panel";
import {DownloadPanel} from "./download-panel";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { router, type Href } from "expo-router";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  Page,
  MenuGroup,
  NavigationRow,
  TileGrid,
  type Tile,
  Section,
  Text,
  Toggle,
  useAction,
  plural,
} from "./ui";
import { memberName, useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { Avatar } from "./profile";
import { useIntimacy } from "~/lib/bm/intimacy";
import { assertResult, saveOwnProfile, supabase } from "~/lib/bm/client";
import { useTheme } from "~/theming/ThemeProvider";
import { sessionStorageAvailable } from "~/lib/bm/storage";
import { useColorScheme } from "~/lib/useColorScheme";
import {
  disablePush,
  enablePush,
  pushAllowedOnThisDevice,
  pushSupported,
  unregisterThisDevice,
} from "~/lib/bm/push";
import { R, to } from "~/lib/bm/routes";
import { DeveloperSection } from "./developer";
import { GuiCopyPreferences } from "./gui-copy-editor";
import { HOST_NAME } from "~/lib/bm/host-name";
import { usePowersSwitch } from "~/lib/bm/powers";
import { forgetMemories, usePersona } from "~/lib/bm/persona";
import { PersonaChoices } from "./persona-picker";
import { ConfirmAction } from "./baby-names-parts";

function MenuRow({
  icon,
  title,
  subtitle,
  href,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  href: Href;
}) {
  return (
    <NavigationRow
      icon={icon}
      title={title}
      subtitle={subtitle}
      onPress={() => router.push(href)}
    />
  );
}

/**
 * "Me" lives inside the Us tab: these blocks render in the viewer's own section of Us
 * (profile card, their links, settings and support) and the partner's profile links in theirs.
 */
export function MeCard({ intimacy }: { intimacy: ReturnType<typeof useIntimacy> }) {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  const named = !!bm.profile?.display_name?.trim();
  const title = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const name = named ? bm.profile!.display_name : husband ? his : title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Edit your profile"
      onPress={() => router.push(R.profile)}
      className="rounded-3xl web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <Card glow>
        <View className="flex-row items-center gap-4">
          <Avatar path={intimacy.mine?.avatar_path} name={name} size={56} />
          <View className="flex-1 gap-0.5">
            <Eyebrow>{"Me · " + (husband ? his : title)}</Eyebrow>
            <Text className="text-h3" numberOfLines={1}>
              {named ? name : "Add your name"}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {!named
                ? intimacy.mine?.safeword_stop?.trim()
                  ? "Tap to add your name"
                  : "Tap to add your name, safewords and limits"
                : intimacy.mine?.safeword_stop?.trim()
                  ? "Safeword set · " +
                    (intimacy.mine.hard_limits.length
                      ? plural(intimacy.mine.hard_limits.length, "hard no", "hard nos")
                      : "no hard nos")
                  : "Tap to set your safewords and limits"}
            </Text>
          </View>
          <LucideIcon name="ChevronRight" className="h-5 w-5 text-muted-foreground" />
        </View>
      </Card>
    </Pressable>
  );
}

/** The viewer's own profile shortcuts. */
export function MyTiles() {
  return (
    <Section title="You">
      <TileGrid
        tiles={[
          { icon: "Flame", label: "What I crave", href: R.desire },
          { icon: "PersonStanding", label: "My body list", href: R.body },
          { icon: "Sparkles", label: "Talk to Scott", href: R.host },
        ]}
      />
    </Section>
  );
}

/** The partner's profile, body list and cravings (read-only screens). */
export function PartnerTiles({ intimacy }: { intimacy: ReturnType<typeof useIntimacy> }) {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  const joined = !!bm.relationship?.partner_joined;
  const title = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const partnerName = intimacy.partner
    ? memberName(bm.relationship, intimacy.partner)
    : husband
      ? "Your " + title
      : "Your " + his;
  const tiles: Tile[] = [
    {
      icon: "HeartHandshake",
      label: joined ? "Limits & safewords" : "Their profile",
      href: R.partnerProfile,
    },
  ];
  if (joined)
    tiles.push(
      { icon: "ScanHeart", label: "Body list", href: R.partnerBody },
      {
        icon: "Eye",
        label: husband ? "What she craves" : "What he craves",
        href: R.partnerDesire,
      },
    );
  return (
    <Section title={joined ? partnerName : "Your partner"}>
      <TileGrid tiles={tiles} />
    </Section>
  );
}

/** Settings, house rules and the permanent Log a Bug row — two taps from the Lair. */
export function AccountRows() {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  const joined = !!bm.relationship?.partner_joined;
  const title = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  return (
    <>
      <Section title="App & account">
        <MenuGroup>
          {/* Only she chooses what you're both called; Profile is where she changes it. */}
          {!husband && (
            <MenuRow
              icon="Tag"
              title="Names & titles"
              subtitle={"You’re “" + title + "” · he’s “" + his + "”"}
              href={R.profile}
            />
          )}
          {/* Only useful while the invitation is still open; once linked there's nothing to do. */}
          {husband && !joined && (
            <MenuRow
              icon="Link"
              title="Partner connection"
              subtitle={"Invite your " + title}
              href={R.partner}
            />
          )}
          <MenuRow
            icon="ScrollText"
            title="House rules & economy"
            subtitle={husband ? "Rules, points, penance and pet tuning" : "The rules you live by"}
            href={R.house}
          />
          <MenuRow
            icon="HeartHandshake"
            title="Live Play & controls"
            subtitle="Shared stages, voice setup, notifications and deadline controls"
            href={R.coupleExperience}
          />
          <MenuRow
            icon="Mic"
            title="Voice Labs"
            subtitle="Create AI characters, preview voices and manage partner voices"
            href={R.voiceLabs}
          />
          <MenuRow
            icon="SlidersHorizontal"
            title="Preferences"
            subtitle="Notifications and mood lighting"
            href={R.preferences}
          />
          <MenuRow
            icon="DatabaseBackup"
            title="Safety copies"
            subtitle="Keep a private copy of your space somewhere else"
            href={R.backups}
          />
          <MenuRow
            icon="KeyRound"
            title="Account & security"
            subtitle="Email, password, log out, leave or delete"
            href={R.account}
          />
        </MenuGroup>
      </Section>
      <Section title="Support & diagnostics">
        <PerformancePanel/>
        <OfflinePanel/>
        <DownloadPanel/>
        <MenuGroup>
          <MenuRow
            icon="Bug"
            title="Log a Bug"
            subtitle="Something misbehaving? Tell us in seconds"
            href={R.bugs}
          />
        </MenuGroup>
      </Section>
    </>
  );
}

type PrefKey =
  | "in_app_notifications"
  | "email_notifications"
  | "reminder_notifications"
  | "notify_tasks"
  | "notify_alerts"
  | "notify_live"
  | "notify_journal"
  | "notify_contraception";
type PrefRow = { key: PrefKey; icon: IconName; title: string; subtitle: string };

const TOPICS: PrefRow[] = [
  {
    key: "notify_tasks",
    icon: "ListChecks",
    title: "Orders & tasks",
    subtitle: "Assignments, reviews, proof, rewards",
  },
  {
    key: "reminder_notifications",
    icon: "AlarmClock",
    title: "Reminders",
    subtitle: "Nudges when something is due",
  },
  {
    key: "notify_alerts",
    icon: "HeartHandshake",
    title: "Notify & permission",
    subtitle: "Notifies, asks and answers from your partner",
  },
  {
    key: "notify_live",
    icon: "Radio",
    title: "Live sessions",
    subtitle: "Invites, control and safewords",
  },
  {
    key: "notify_journal",
    icon: "NotebookPen",
    title: "Journal",
    subtitle: "Fantasies, notes, comments",
  },
  {
    key: "notify_contraception",
    icon: "ShieldCheck",
    // Contract B6 6.9: cycle heads-ups share this switch, relabelled "Family planning".
    title: "Family planning",
    subtitle: "Cycle heads-ups, contraception check-ins and reviews",
  },
];

/** One tappable row with a switch; the whole row toggles. */
export function SwitchRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
  disabled = false,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={onChange}
      className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
        <LucideIcon name={icon} className="h-5 w-5 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h5">{title}</Text>
        {!!subtitle && <Text className="text-caption text-muted-foreground">{subtitle}</Text>}
      </View>
      <View pointerEvents="none">
        <Toggle value={value} onPress={onChange} label={title} disabled={disabled} />
      </View>
    </Pressable>
  );
}

/** Who answers in the AI chat: Scott or Isabel bot. Saves the moment you tap. */
function PersonaSection() {
  const voice = usePersona();
  const a = useAction();
  const [forgotten, setForgotten] = useState(false);
  if (!voice.canSave) return null;
  return (
    <Section title="Your AI">
      <PersonaChoices
        value={voice.asked ? voice.persona : undefined}
        disabled={a.busy || voice.loading}
        onPick={(p) => void a.run(() => voice.choose(p))}
      />
      {/* Scott and Isabel each remember you between chats; this wipes both so they start over. */}
      <ConfirmAction
        icon="Eraser"
        label="Make them forget me"
        confirmLabel="Tap again to wipe their memories"
        disabled={a.busy}
        onConfirm={() =>
          void a.run(async () => {
            await forgetMemories();
            setForgotten(true);
          })
        }
      />
      {forgotten && <Hint>Done. They’ll meet you fresh next time.</Hint>}
      <ErrorBox message={a.error} />
    </Section>
  );
}

/** Each partner's switch for Scott's extraordinary powers, and his developer menu. */
function ScottPowersSection() {
  const bm = useBM();
  const sw = usePowersSwitch();
  const a = useAction();
  if (!bm.relationship?.partner_joined) return null;
  const partner = sw.husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  return (
    <Section title={HOST_NAME}>
      <MenuGroup>
        <SwitchRow
          icon="Sparkles"
          title="Extraordinary powers"
          subtitle={
            sw.on
              ? "On: he can act on anything, for either of you"
              : "Off: the normal Scott — he talks and suggests, nothing more"
          }
          value={sw.on}
          onChange={() => void a.run(sw.toggle)}
          disabled={a.busy || sw.loading || sw.unavailable}
        />
        <NavigationRow
          icon="Bug"
          title={HOST_NAME + "’s developer menu"}
          subtitle="Log a bug or a request with his help, in detail"
          onPress={() => router.push(to(R.host, { support: "1" }))}
        />
        <NavigationRow
          icon="Map"
          title={"Plan a change with " + HOST_NAME}
          subtitle="He writes the plan; each app’s agent builds from it"
          onPress={() => router.push(to(R.host, { support: "plan" }))}
        />
      </MenuGroup>
      <Hint>
        {"This switch only changes how " +
          HOST_NAME +
          " behaves with you. Off, he’s the usual confidant. On, you’re both this app’s developers, so he isn’t limited by role: tasks, rewards, penance, points and Pet Tokens, reminders, petitions, asks, house rules, notes, focus, questions, levels, your pet — and your " +
          partner +
          "’s profile and settings too, with no privacy walls between you. Every action is still a card in his chat: nothing happens until you tap Do it. Where the server keeps something to one of you, the card says so."}
      </Hint>
      <ErrorBox message={a.error} />
    </Section>
  );
}

/** Notifications and appearance. Every switch saves the moment it flips. */
const FAQ_ENTRIES: { id: string; category: string; question: string; answer: string; href?: Href; label?: string }[] = [
  { id: "start", category: "Getting started", question: "Where do I find everything?", answer: "The Lair is your home dashboard. The bottom tabs lead to Good Girl, Tasks, Penance, Diary and Us. Use Us to manage your profile and Preferences.", href: R.home, label: "Open the Lair" },
  { id: "partner", category: "Getting started", question: "How do I connect my partner?", answer: "Open Partner connection in Us. Follow the setup instructions together and make sure both accounts are linked before using shared features.", href: R.partner, label: "Partner connection" },
  { id: "reminders", category: "Reminders & Pet Tokens", question: "Where are the reminders to earn Pet Tokens?", answer: "Open the Lair, find Today's reminders and choose See all, or open Daily reminders directly. The wife can add a custom reminder or select a linked app task. The husband can review her requests.", href: R.reminders, label: "Open Daily reminders" },
  { id: "add", category: "Reminders & Pet Tokens", question: "How does the wife create a reminder?", answer: "Choose Add a reminder, enter a title, optional details, time and repeat schedule, then send it for approval. An approved reminder becomes locked and appears on its scheduled days.", href: R.reminders, label: "Create or view reminders" },
  { id: "approval", category: "Reminders & Pet Tokens", question: "How does the husband approve a reminder and set tokens?", answer: "Open Daily reminders on the husband's account. Find the wife's requests, enter Pet Tokens each time she does it, then choose Approve & lock. Review existing reminders there too.", href: R.reminders, label: "Review reminders" },
  { id: "earn", category: "Reminders & Pet Tokens", question: "How do I earn Pet Tokens?", answer: "Complete an approved reminder on its scheduled day. Custom reminders can be ticked off; linked activities may tick automatically when logged. Approved reminders pay the assigned amount once per day for that reminder. Check the Lair for your pet and balance.", href: R.reminders, label: "View earning reminders" },
  { id: "missing", category: "Reminders & Pet Tokens", question: "Why is a reminder missing or unpaid?", answer: "Check whether it was approved, scheduled for today, archived or deleted during a reset. Check that the linked activity was logged and the app has finished loading. If it remains missing, use the Bug log. Do not repeatedly create duplicate reminders.", href: R.reminders, label: "Check reminders" },
  { id: "tasks", category: "Tasks & rewards", question: "Where are my tasks and Good Girl duties?", answer: "Use the Good Girl and Tasks tabs for assigned activities. Read each item's instructions and use the completion or review actions shown on that item.", href: R.tasks, label: "Open Tasks" },
  { id: "duties", category: "Tasks & rewards", question: "Where are Good Boy Duties?", answer: "Open Good Boy Duties to view the husband's assigned duties. Follow the item's displayed completion and review flow.", href: R.favours, label: "Open Good Boy Duties" },
  { id: "rewards", category: "Tasks & rewards", question: "Where do I find my rewards?", answer: "Open Rewards to view available rewards and their requirements. Check the displayed balance and cost before requesting or redeeming anything.", href: R.rewards, label: "Open Rewards" },
  { id: "review", category: "Tasks & rewards", question: "Where are requests waiting for approval?", answer: "Open Needs you to review pending requests. Check the details before approving or declining. The available actions depend on your role and the request type.", href: R.approvals, label: "Open Needs you" },
  { id: "penance", category: "Tasks & rewards", question: "Where do I find Penance?", answer: "Open the Penance tab to view records and their status. Discuss and agree on any activity together; either partner can decline or stop an activity.", href: R.punishments, label: "Open Penance" },
  { id: "calendar", category: "Shared life", question: "Where can I see dates and planned activities?", answer: "Use Calendar to review dates and shared plans. Open an item to check its details or make permitted changes.", href: R.calendar, label: "Open Calendar" },
  { id: "family", category: "Shared life", question: "Where is Family planning?", answer: "Open Family planning for shared planning tools and related sections. Check the information shown there together.", href: R.familyPlanning, label: "Open Family planning" },
  { id: "library", category: "Shared life", question: "Where is the Library?", answer: "Open Library to browse saved reference material and available categories. Use its own controls to add or locate entries.", href: R.library, label: "Open Library" },
  { id: "accountability", category: "Shared life", question: "Where is Accountability?", answer: "Open Accountability to review its available tracking and check-in tools. Use the app's displayed controls to add or review records.", href: R.accountability, label: "Open Accountability" },
  { id: "live", category: "Shared life", question: "Where is Live Play?", answer: "Open Live Play & controls for guided experiences and available controls. Features depend on the installed version and device. Agree on participation and stop whenever either partner wishes.", href: R.coupleExperience, label: "Open Live Play" },
  { id: "notifications", category: "Settings & help", question: "Why am I not receiving notifications?", answer: "In Preferences, check Phone, Email, Inbox and topic switches. Check Android or iOS notification permissions and connectivity. Muted topics can still appear in the app inbox.", href: R.notifications, label: "Open Inbox" },
  { id: "look", category: "Settings & help", question: "Can I change the app's appearance?", answer: "In Preferences, use Arcade interface to switch between Original and Arcade, and Mood lighting to change the theme. The interface choice is individual; shared data stays shared." },
  { id: "updates", category: "Settings & help", question: "Where do I see new updates?", answer: "Open What's new in Preferences for release notes. An update may need an app restart or a new installed build; the notes do not guarantee that every device is up to date.", href: R.updates, label: "Open What's new" },
  { id: "sync", category: "Settings & help", question: "What if the app is slow or data is missing?", answer: "Check your connection and account, allow sections to load, and use any Retry action shown. Review offline or performance diagnostics where available. Avoid deleting data just to troubleshoot.", href: R.bugs, label: "Open Bug log" },
  { id: "bug", category: "Settings & help", question: "How do I report a problem?", answer: "Open the Bug log. Include the screen, what you expected, what actually happened and the steps to reproduce it. Do not include passwords or private media.", href: R.bugs, label: "Report a bug" },
  { id: "privacy", category: "Settings & help", question: "Where are my account and privacy settings?", answer: "Open Account & security to review available account actions. Read confirmation prompts carefully before leaving a relationship or deleting an account.", href: R.account, label: "Account & security" },
  { id: "sentry", category: "Settings & help", question: "Where is Sentry Mode?", answer: "On supported Android builds, find Sentry Mode under Preferences in Phone protection. Review its settings, permissions and safe use before arming it. Avoid loud alarms or flashing lights near sleeping children or anyone sensitive to them.", href: R.sentryMode, label: "Open Sentry Mode" },
];

function PreferencesFaq() {
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const available = FAQ_ENTRIES.filter((item) => item.id !== "sentry" || Platform.OS === "android");
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = available.filter((item) => terms.every((term) =>
    (item.category + " " + item.question + " " + item.answer).toLowerCase().includes(term)
  ));
  return (
    <Section title="Help & FAQ">
      <Card>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: visible }}
          onPress={() => setVisible((v) => !v)}
          className="flex-row items-center gap-3 py-2"
        >
          <View className="flex-1 gap-1">
            <Text className="text-h6">FAQ & app guide</Text>
            <Hint>Find a feature, learn how it works, or jump straight to it.</Hint>
          </View>
          <LucideIcon name={visible ? "ChevronDown" : "ChevronRight"} className="h-5 w-5 text-muted-foreground" />
        </Pressable>
        {visible && (
          <View className="gap-4">
            <Field label="Search the guide" value={query} onChange={setQuery} placeholder="Try Pet Tokens, reminders or notifications" />
            {matches.length === 0 && <Hint>No matching questions. Try a different search.</Hint>}
            {Array.from(new Set(matches.map((item) => item.category))).map((category) => (
              <View key={category} className="gap-2">
                <Eyebrow>{category}</Eyebrow>
                {matches.filter((item) => item.category === category).map((item) => {
                  const open = expanded === item.id;
                  return (
                    <View key={item.id} className="gap-2 rounded-2xl border border-border p-3">
                      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
                        onPress={() => setExpanded(open ? null : item.id)} className="min-h-12 flex-row items-center gap-2">
                        <View className="flex-1"><Text className="text-h6">{item.question}</Text></View>
                        <LucideIcon name={open ? "ChevronDown" : "ChevronRight"} className="h-4 w-4 text-muted-foreground" />
                      </Pressable>
                      {open && (
                        <View className="gap-3">
                          <Text className="text-body leading-6">{item.answer}</Text>
                          {item.href && <Action secondary label={item.label ?? "Open feature"} onPress={() => { if (item.href) router.push(item.href); }} />}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </Card>
    </Section>
  );
}

export function PreferencesScreen() {
  const bm = useBM();
  const { theme, setTheme } = useTheme();
  const { setColorScheme } = useColorScheme();
  const uid = bm.session?.user.id;
  const [pending, setPending] = useState<Partial<Record<PrefKey, boolean>>>({});
  const pendingKeys=useRef(new Set<PrefKey>());
  const scopeRef=useRef(uid);scopeRef.current=uid;
  useEffect(()=>{pendingKeys.current.clear();setPending({});},[uid]);
  const [push, setPush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [error, setError] = useState("");
  const [modeBusy, setModeBusy] = useState(false);
  const pushOn = !!bm.profile?.push_notifications;

  // The switch shows push as on only when the account wants it and this phone allows it.
  useEffect(() => {
    let live = true;
    void pushAllowedOnThisDevice().then((ok) => live && setPush(pushOn && ok));
    return () => {
      live = false;
    };
  }, [pushOn]);

  const value = (key: PrefKey) => pending[key] ?? bm.profile?.[key] ?? true;

  async function flip(key: PrefKey) {
    if (!uid||pendingKeys.current.has(key)) return;
    pendingKeys.current.add(key);
    const owner=uid;
    const next = !value(key);
    setError("");
    setPending((p) => ({ ...p, [key]: next }));
    try {
      await saveOwnProfile(uid, {
        [key]: next,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      if(scopeRef.current===owner)await bm.refresh();
    } catch (e) {
      if(scopeRef.current===owner)setError(e instanceof Error ? e.message : "Couldn’t save that. Try again.");
    } finally {
      if(scopeRef.current===owner){pendingKeys.current.delete(key);setPending(({ [key]: _done, ...rest }) => rest);}
    }
  }

  async function flipMode() {
    if (!uid || modeBusy) return;
    setModeBusy(true);
    setError("");
    try {
      await saveOwnProfile(uid, { ui_mode: bm.profile?.ui_mode === "arcade" ? "original" : "arcade" });
      await bm.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change your interface.");
    } finally {
      setModeBusy(false);
    }
  }

  async function flipPush() {
    if (!uid || pushBusy) return;
    const next = !push;
    setError("");
    setPush(next);
    setPushBusy(true);
    try {
      // Turning on asks the phone for permission and can be refused.
      if (next) await enablePush(uid);
      else await disablePush(uid);
      await bm.refresh();
    } catch (e) {
      setPush(!next);
      setError(e instanceof Error ? e.message : "Couldn’t change phone notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  const email = value("email_notifications");
  const reachable = push || email;
  return (
    <Page>
      <Heading title="Preferences" subtitle="Turn-ons & turn-offs. For the app, anyway." />
      <ErrorBox message={error} />
      <PreferencesFaq />

      <Section title="Interface">
        <MenuGroup>
          <SwitchRow
            icon="Gamepad2"
            title="Arcade interface"
            subtitle={modeBusy ? "Saving your choice…" : bm.profile?.ui_mode === "arcade" ? "Arcade is active. Turn off for Original." : "Original is active. Turn on for Arcade."}
            value={bm.profile?.ui_mode === "arcade"}
            onChange={() => void flipMode()}
            disabled={modeBusy}
          />
        </MenuGroup>
        <Hint>This preference is saved to your account. Your partner chooses independently. All relationship data remains shared.</Hint>
      </Section>

      <GuiCopyPreferences />

      <Section title="How we reach you">
        <MenuGroup>
          {pushSupported ? (
            <SwitchRow
              icon="Smartphone"
              title="Phone"
              subtitle={
                pushBusy
                  ? "Checking with your phone…"
                  : "Lock screen says “You have a private update.”"
              }
              value={push}
              onChange={() => void flipPush()}
              disabled={pushBusy}
            />
          ) : (
            <SwitchRow
              icon="Smartphone"
              title="Phone"
              subtitle={Platform.OS === "web"
                ? "Available in the iPhone and Android app"
                : "Remote push needs Firebase configuration in this Android build"}
              value={false}
              onChange={() => undefined}
              disabled
            />
          )}
          <SwitchRow
            icon="Mail"
            title="Email"
            subtitle="Discreet. Never says what happened"
            value={email}
            disabled={pending.email_notifications!==undefined}
            onChange={() => void flip("email_notifications")}
          />
          <SwitchRow
            icon="Inbox"
            title="Inbox"
            subtitle="New orders and replies inside the app"
            value={value("in_app_notifications")}
            disabled={pending.in_app_notifications!==undefined}
            onChange={() => void flip("in_app_notifications")}
          />
        </MenuGroup>
      </Section>

      <Section title="What we tell you about">
        <MenuGroup>
          {TOPICS.map((t) => (
            <SwitchRow
              key={t.key}
              icon={t.icon}
              title={t.title}
              subtitle={t.subtitle}
              value={value(t.key)}
              disabled={pending[t.key]!==undefined}
              onChange={() => void flip(t.key)}
            />
          ))}
        </MenuGroup>
        <Hint>
          {reachable
            ? "Muted topics stay in your inbox. They just won’t buzz your phone or hit your email."
            : "Phone and email are off, so these only shape what reaches you once you turn one back on."}
        </Hint>
      </Section>

      <Section title="AI connections">
        <MenuGroup>
          <MenuRow
            icon="Sparkles"
            title="Connect an AI app"
            subtitle="Manage assistants that can reach your Scott.AI space"
            href={R.aiConnections}
          />
        </MenuGroup>
      </Section>

      <PersonaSection />

      <ScottPowersSection />

      <DeveloperSection />

      <WidgetDeck id="preferences-look" title="Appearance" widgets={[
      {id:"look",title:"Mood lighting",halfSafe:true,content:<Section title="Look">
        <MenuGroup>
          <SwitchRow
            icon="Moon"
            title="Mood lighting"
            subtitle="Dark mode"
            value={theme.name === "dark"}
            onChange={() => {
              const next = theme.name === "dark" ? "light" : "dark";
              setColorScheme(next);
              setTheme(next);
            }}
          />
        </MenuGroup>
      </Section>},
      ...(Platform.OS === "android" ? [{id:"sentry-mode",title:"Sentry Mode",halfSafe:true,content:<Section title="Phone protection"><MenuGroup><NavigationRow icon="Lock" title="Sentry Mode" subtitle="Overnight alarm and optional partner alert" onPress={() => router.push(R.sentryMode)} /></MenuGroup></Section>}] : []),
      {id:"about",title:"What's new",halfSafe:true,content:<Section title="About">
        <MenuGroup>
          <NavigationRow
            icon="Sparkles"
            title="What's new"
            subtitle="Every update that changes how you use the app"
            onPress={() => router.push(R.updates)}
          />
        </MenuGroup>
      </Section>}
      ]}/>
    </Page>
  );
}

export function AccountScreen() {
  const bm = useBM();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [danger, setDanger] = useState("");
  const [deleteText, setDeleteText] = useState("");
  const a = useAction();
  return (
    <Page>
      <Heading title="Account & security" subtitle="The boring-but-important bits." />
      <Card>
        <Text className="text-h5">Signed in as</Text>
        <Hint>{bm.session?.user.email}</Hint>
        {!sessionStorageAvailable() && (
          <Hint>
            Saved sign-in is blocked by this browser. You may need to log in again after closing or
            reloading this tab.
          </Hint>
        )}
        <Hint>
          Role:{" "}
          {bm.relationship?.role === "husband"
            ? husbandTitle(bm.relationship)
            : wifeTitle(bm.relationship)}{" "}
          · {bm.relationship?.partner_joined ? "Partner connected" : "Waiting for partner"}
        </Hint>
        <Hint>Roles are locked in when you create or join. No switching sides.</Hint>
      </Card>
      <Card>
        <Text className="text-h3">Change your password</Text>
        <Field
          label="New password"
          secret
          value={password}
          onChange={setPassword}
          maxLength={128}
        />
        <Field
          label="Confirm new password"
          secret
          value={confirmation}
          onChange={setConfirmation}
          maxLength={128}
        />
        <Action
          label="Update password"
          secondary
          disabled={a.busy}
          onPress={() =>
            void a.run(async () => {
              if (password.length < 8)
                throw new Error("At least 8 characters, please. Size matters here.");
              if (password !== confirmation) throw new Error("Those passwords don’t match. Focus.");
              assertResult(await supabase.auth.updateUser({ password }));
              setPassword("");
              setConfirmation("");
              a.setMessage("Password changed. Don’t tell anyone.");
            })
          }
        />
      </Card>
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
      <Action
        label="Log out (you’ll be back)"
        icon="LogOut"
        secondary
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            await unregisterThisDevice();
            // This device only; a partner's or other devices' sessions are left alone.
            assertResult(await supabase.auth.signOut({ scope: "local" }));
            router.replace(R.auth);
          })
        }
      />
      <Card>
        <Text className="text-h3">Your safeword, basically</Text>
        <Hint>
          Leaving closes the relationship for both partners and invalidates invitations. Both of you
          are logged out immediately. Shared records and points are retained in the closed
          relationship, but neither partner can access them. Your account remains yours.
        </Hint>
        <Action
          label="Leave relationship"
          danger
          disabled={a.busy}
          onPress={() => {
            setDanger("leave");
            setDeleteText("");
          }}
        />
        <Hint>
          Deleting your account permanently removes your sign-in and private profile. It also closes
          your relationship. Shared history is retained with access revoked.
        </Hint>
        <Action
          label="Delete account"
          danger
          disabled={a.busy}
          onPress={() => setDanger("delete")}
        />
      </Card>
      {!!danger && (
        <Card>
          <Text className="text-h3">
            {danger === "leave" ? "Close your relationship?" : "Permanently delete your account?"}
          </Text>
          <Hint>
            {danger === "leave"
              ? "This revokes access to shared data for both partners and logs you both out right away. This cannot be undone."
              : "This revokes access to shared data for both partners. This cannot be undone."}
          </Hint>
          {danger === "delete" && (
            <Field
              label="Type DELETE MY ACCOUNT"
              value={deleteText}
              onChange={setDeleteText}
              maxLength={30}
            />
          )}
          <Action
            label={
              a.busy
                ? "One sec…"
                : danger === "leave"
                  ? "Confirm leave relationship"
                  : "Confirm account deletion"
            }
            disabled={a.busy || (danger === "delete" && deleteText !== "DELETE MY ACCOUNT")}
            onPress={() =>
              void a.run(async () => {
                if (danger === "leave") {
                  assertResult(await supabase.rpc("bm_leave_relationship"));
                  // The provider sees the relationship is gone and signs this device out;
                  // the partner's device follows within seconds.
                  await bm.refresh();
                  router.replace(R.auth);
                } else {
                  const result = await supabase.functions.invoke("delete-account", {
                    body: { confirmation: deleteText },
                  });
                  if (result.error) {
                    let detail = "Account deletion could not be completed. Please retry.";
                    if ("context" in result.error && result.error.context instanceof Response) {
                      try {
                        const body = (await result.error.context.json()) as { error?: string };
                        detail = body.error || detail;
                      } catch {
                        // Non-JSON error body (gateway/CORS); keep the friendly message.
                      }
                    }
                    throw new Error(detail);
                  }
                  if (!result.data?.deleted)
                    throw new Error("The server did not confirm account deletion.");
                  await supabase.auth.signOut({ scope: "local" });
                  router.replace(R.auth);
                }
                setDanger("");
              })
            }
          />
          <Action
            label="Cancel"
            secondary
            disabled={a.busy}
            onPress={() => {
              setDanger("");
              setDeleteText("");
            }}
          />
        </Card>
      )}
    </Page>
  );
}
