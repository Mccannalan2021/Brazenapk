import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { AddPhoto, PhotoView } from "./photo";
import {
  Action,
  BackBar,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Glow,
  Heading,
  Hint,
  Loading,
  Meta,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { type Relationship, useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { type Photo, photoUrl } from "~/lib/bm/photos";
import {
  type Diagnostics,
  breadcrumbFor,
  recentRoutes,
  screenName,
  snapshot,
} from "~/lib/bm/diagnostics";
import {
  type BugEntry,
  type BugStatus,
  type Role,
  type Severity,
  DETAILS_MAX,
  SEVERITIES,
  STATUS_LABEL,
  TITLE_MAX,
  attachPhoto,
  bugEntries,
  bugPhoto,
  describeProblem,
  deviceLine,
  discardQueued,
  flush,
  heldPhoto,
  openBugsText,
  setBugStatus,
  submitBug,
  useBugQueue,
} from "~/lib/bm/bugs";

/** Fixed reports leave the log (their rows stay in the database, so nothing is lost). */
const FILTERS = ["All", "Open", "In progress", "Requests"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_STATUS: Record<Filter, BugStatus | null> = {
  All: null,
  Open: "open",
  Requests: null,
  "In progress": "in_progress",
};

function roleName(relationship: Relationship | null, role: Role) {
  return role === "husband" ? husbandTitle(relationship) : wifeTitle(relationship);
}

// ---------------------------------------------------------------------------------------------
// Badges

function Badge({
  icon,
  label,
  box,
  text,
  dot,
}: {
  icon?: IconName;
  label: string;
  box: string;
  text: string;
  dot?: string;
}) {
  return (
    <View className={"flex-row items-center gap-1.5 rounded-full px-2.5 py-1 " + box}>
      {!!dot && <View className={"h-2 w-2 rounded-full " + dot} />}
      {!!icon && <LucideIcon name={icon} className={"h-3 w-3 " + text} />}
      <Text className={"text-caption " + text}>{label}</Text>
    </View>
  );
}

function SeverityBadge({ severity }: { severity: Severity }) {
  const label = SEVERITIES.find((s) => s.key === severity)?.label ?? "Broken";
  if (severity === "blocking")
    return (
      <Badge label={label} box="bg-destructive/15" text="text-destructive" dot="bg-destructive" />
    );
  if (severity === "broken")
    return <Badge label={label} box="bg-primary/15" text="text-foreground" dot="bg-primary" />;
  return (
    <Badge label={label} box="bg-muted" text="text-muted-foreground" dot="bg-muted-foreground" />
  );
}

function StatusBadge({ entry }: { entry: BugEntry }) {
  if (entry.pending)
    return entry.pending.sending ? (
      <Badge icon="Loader" label="Sending…" box="bg-muted" text="text-muted-foreground" />
    ) : (
      <Badge icon="CloudOff" label="Waiting to send" box="bg-tertiary/15" text="text-tertiary" />
    );
  if (entry.status === "in_progress")
    return <Badge icon="Wrench" label="In progress" box="bg-tertiary/15" text="text-tertiary" />;
  if (entry.status === "fixed")
    return <Badge icon="CircleCheck" label="Fixed" box="bg-success/15" text="text-success" />;
  return <Badge icon="CircleDot" label="Open" box="border border-border" text="text-foreground" />;
}

// ---------------------------------------------------------------------------------------------
// Card pieces

/** Small private thumbnail beside the title; the full photo shows when the card is open. */
function Thumb({ path }: { path: string }) {
  const [url, setUrl] = useState("");
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      photoUrl(path)
        .then((u) => alive && setUrl(u))
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [path]),
  );
  return (
    <View className="h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-muted">
      {url ? (
        <Image
          source={{ uri: url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="none"
          accessibilityLabel="Photo attached to this report"
        />
      ) : (
        <LucideIcon name="Image" className="h-5 w-5 text-muted-foreground" />
      )}
    </View>
  );
}

function Label({ children }: { children: string }) {
  return (
    <Text className="text-caption uppercase tracking-[1.2px] text-muted-foreground">
      {children}
    </Text>
  );
}

function Line({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <View className="flex-row items-start gap-2">
      <LucideIcon name={icon} className="mt-0.5 h-3.5 w-3.5 text-muted-foreground" />
      <Text className="flex-1 text-caption leading-5 text-foreground">{children}</Text>
    </View>
  );
}

function DiagnosticsBlock({ d }: { d: Diagnostics }) {
  const [all, setAll] = useState(false);
  const problems = d.recent.slice().reverse();
  const shown = all ? problems : problems.slice(0, 4);
  return (
    <View className="gap-2 rounded-2xl border border-border bg-background/60 p-3">
      <Label>Diagnostics</Label>
      <Line icon="Smartphone">{deviceLine(d) || "Device unknown"}</Line>
      {!!d.at && <Line icon="Clock">{"Captured " + formatWhen(d.at)}</Line>}
      {d.routes.length > 0 && (
        <Line icon="Route">
          {"Last screens: " +
            d.routes
              .slice(-5)
              .map((r) => screenName(r.path))
              .join(" → ")}
        </Line>
      )}
      {problems.length ? (
        <View className="gap-1.5">
          <Line icon="TriangleAlert">
            {plural(
              problems.length,
              "recent error or failed request",
              "recent errors or failed requests",
            )}
          </Line>
          {shown.map((p, i) => (
            <View key={i} className="ml-5 border-l border-border pl-2.5">
              <Text className="text-caption leading-5 text-muted-foreground">
                {(p.at ? formatWhen(p.at) + " · " : "") + describeProblem(p)}
              </Text>
            </View>
          ))}
          {problems.length > 4 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAll((x) => !x)}
              hitSlop={8}
              className="ml-5 self-start"
            >
              <Text className="text-caption text-secondary-foreground underline">
                {all ? "Show fewer" : "Show all " + problems.length}
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Line icon="ShieldCheck">No recent errors or failed requests.</Line>
      )}
      {all && !!d.browser && <Line icon="Globe">{d.browser}</Line>}
    </View>
  );
}

function History({
  entry,
  nameOf,
}: {
  entry: BugEntry;
  nameOf: (id: string, role: Role) => string;
}) {
  const rows = [
    {
      id: "logged",
      label: "Logged by " + nameOf(entry.authorId, entry.report.role),
      at: entry.at,
      icon: "Bug" as IconName,
    },
    ...entry.history.map((h) => ({
      id: h.id,
      label: STATUS_LABEL[h.status] + " · " + nameOf(h.authorId, h.role),
      at: h.at,
      icon: (h.status === "fixed"
        ? "CircleCheck"
        : h.status === "in_progress"
          ? "Wrench"
          : "RotateCcw") as IconName,
    })),
  ];
  return (
    <View className="gap-2">
      <Label>History</Label>
      {rows.map((r, i) => (
        <View key={r.id} className="flex-row items-center gap-2.5">
          <View
            className={
              "h-6 w-6 items-center justify-center rounded-full " +
              (i === rows.length - 1 ? "bg-primary" : "bg-muted")
            }
          >
            <LucideIcon
              name={r.icon}
              className={
                "h-3 w-3 " +
                (i === rows.length - 1 ? "text-primary-foreground" : "text-muted-foreground")
              }
            />
          </View>
          <Text className="flex-1 text-caption text-foreground">{r.label}</Text>
          <Text className="text-caption text-muted-foreground">{formatWhen(r.at)}</Text>
        </View>
      ))}
    </View>
  );
}

function StatusActions({ entry, onChanged }: { entry: BugEntry; onChanged: () => void }) {
  const bm = useBM();
  const a = useAction();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const role: Role = bm.relationship?.role ?? "wife";
  const move = (status: BugStatus) =>
    void a.run(async () => {
      await setBugStatus(rid, uid, role, entry.id, status);
      onChanged();
    });
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {entry.status === "open" && (
          <>
            <SmallButton
              icon="Wrench"
              label="Working on it"
              disabled={a.busy}
              onPress={() => move("in_progress")}
            />
            <SmallButton
              icon="CircleCheck"
              label="Fixed — remove"
              disabled={a.busy}
              onPress={() => move("fixed")}
            />
          </>
        )}
        {entry.status === "in_progress" && (
          <>
            <SmallButton
              icon="CircleCheck"
              label="Fixed — remove"
              disabled={a.busy}
              onPress={() => move("fixed")}
            />
            <SmallButton
              icon="RotateCcw"
              label="Back to open"
              disabled={a.busy}
              onPress={() => move("open")}
            />
          </>
        )}
        {entry.status === "fixed" && (
          <SmallButton
            icon="RotateCcw"
            label="Reopen"
            disabled={a.busy}
            onPress={() => move("open")}
          />
        )}
      </View>
      <ErrorBox message={a.error} />
    </View>
  );
}

function PendingActions({ entry }: { entry: BugEntry }) {
  const [confirm, setConfirm] = useState(false);
  const p = entry.pending;
  if (!p) return null;
  return (
    <View className="gap-2 rounded-2xl border border-dashed border-tertiary/50 p-3">
      <Text className="text-caption leading-5 text-foreground">
        {p.sending
          ? "Sending now…"
          : "Saved on this device and retrying by itself" +
            (p.attempts ? " · tried " + plural(p.attempts, "time") : "") +
            (p.lastError ? " · " + p.lastError : "") +
            "."}
      </Text>
      {confirm ? (
        <View className="gap-2">
          <Text className="text-caption leading-5 text-destructive">
            Remove it from this phone? It hasn’t reached the log yet, so it will be gone.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <SmallButton
              icon="Trash2"
              label="Yes, discard"
              onPress={() => discardQueued(entry.id)}
            />
            <SmallButton icon="X" label="Keep trying" onPress={() => setConfirm(false)} />
          </View>
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="RefreshCw"
            label="Send now"
            disabled={p.sending}
            onPress={() => void flush(true)}
          />
          {p.attempts >= 3 && (
            <SmallButton icon="Trash2" label="Discard" onPress={() => setConfirm(true)} />
          )}
        </View>
      )}
    </View>
  );
}

/** Author-only: the photo didn't upload, so offer to send it again (or choose it again). */
function RetryPhoto({ entry, onChanged }: { entry: BugEntry; onChanged: () => void }) {
  const bm = useBM();
  const a = useAction();
  const [photo, setPhoto] = useState<Photo | null>(() => heldPhoto(entry.id));
  const held = heldPhoto(entry.id);
  return (
    <View className="gap-2 rounded-2xl border border-dashed border-border p-3">
      <Text className="text-caption leading-5 text-foreground">
        The photo didn’t make it — the report went without it.
      </Text>
      <AddPhoto value={photo} onChange={setPhoto} disabled={a.busy} label="Choose the photo" />
      {!!photo && (
        <SmallButton
          icon="RefreshCw"
          label={a.busy ? "Uploading…" : held && photo === held ? "Retry photo" : "Add this photo"}
          disabled={a.busy}
          onPress={() =>
            void a.run(async () => {
              await attachPhoto(
                entry,
                bm.relationship?.relationship_id ?? "",
                bm.session?.user.id ?? "",
                photo,
              );
              onChanged();
            })
          }
        />
      )}
      <ErrorBox message={a.error} />
    </View>
  );
}

function BugCard({
  entry,
  open,
  onToggle,
  nameOf,
  onChanged,
}: {
  entry: BugEntry;
  open: boolean;
  onToggle: () => void;
  nameOf: (id: string, role: Role) => string;
  onChanged: () => void;
}) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id;
  const r = entry.report;
  const photo = entry.pending ? null : bugPhoto(r, rid);
  const fixed = entry.status === "fixed" && !entry.pending;
  return (
    <View
      className={
        "overflow-hidden rounded-3xl border bg-card " +
        (entry.pending
          ? "border-dashed border-tertiary/60"
          : r.severity === "blocking" && !fixed
            ? "border-destructive/40"
            : "border-border")
      }
    >
      <View className="flex-row items-start">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={r.title + (open ? ", hide details" : ", show details")}
          accessibilityState={{ expanded: open }}
          onPress={onToggle}
          className="flex-1 gap-2 p-4 active:bg-muted web:hover:bg-muted/50 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
        >
          <View className="flex-row flex-wrap items-center gap-1.5">
            {r.kind === "feature" ? (
              <Meta icon="Lightbulb" text="Feature request" tone="gold" />
            ) : (
              <SeverityBadge severity={r.severity} />
            )}
            <StatusBadge entry={entry} />
          </View>
          <Text className={"text-h5 leading-6 " + (fixed ? "text-muted-foreground" : "")}>
            {r.title}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {nameOf(entry.authorId, r.role) + " · " + formatWhen(entry.at)}
          </Text>
          {!!(r.where.breadcrumb || r.where.path) && (
            <View className="flex-row items-center gap-1.5">
              <LucideIcon name="MapPin" className="h-3.5 w-3.5 text-tertiary" />
              <Text className="flex-shrink text-caption text-tertiary" numberOfLines={1}>
                {r.where.breadcrumb || breadcrumbFor(r.where.path)}
              </Text>
            </View>
          )}
        </Pressable>
        <View className="items-center gap-2 py-4 pr-4">
          {!!photo && <Thumb path={photo} />}
          <LucideIcon
            name={open ? "ChevronUp" : "ChevronDown"}
            className="h-4 w-4 text-muted-foreground"
          />
        </View>
      </View>
      {open && (
        <View className="gap-4 border-t border-border p-4">
          {r.details ? (
            <View className="gap-1.5">
              <Label>What happened</Label>
              <Text className="text-body leading-6">{r.details}</Text>
            </View>
          ) : (
            <Hint>No extra details.</Hint>
          )}
          {!!photo && <PhotoView path={photo} />}
          {!entry.pending && !photo && r.photo_failed && entry.authorId === me && (
            <RetryPhoto entry={entry} onChanged={onChanged} />
          )}
          {!!r.where.path && (
            <View className="gap-1">
              <Label>Where</Label>
              <Text className="text-caption text-foreground">
                {(r.where.breadcrumb || breadcrumbFor(r.where.path)) + "  ·  " + r.where.path}
              </Text>
            </View>
          )}
          {!!r.diagnostics && <DiagnosticsBlock d={r.diagnostics} />}
          {entry.pending ? (
            <PendingActions entry={entry} />
          ) : (
            <>
              <History entry={entry} nameOf={nameOf} />
              <StatusActions entry={entry} onChanged={onChanged} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// The form

function LogBugSheet({
  open,
  onClose,
  onLogged,
  feature = false,
}: {
  open: boolean;
  onClose: () => void;
  onLogged: () => void;
  /** A feature request (switched couples): same form, saved with kind "feature". */
  feature?: boolean;
}) {
  const bm = useBM();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [severity, setSeverity] = useState<Severity>("broken");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [options, setOptions] = useState<string[]>(["/bugs"]);
  const [path, setPath] = useState("/bugs");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const early = useRef<Promise<Diagnostics> | null>(null);
  useEffect(() => {
    if (!open) return;
    // The form opens on the Bug log, so default to the screen visited just before it.
    const visits = recentRoutes()
      .map((r) => r.path)
      .reverse();
    const distinct = visits.filter((p, i) => visits.indexOf(p) === i && p !== "/bugs");
    setOptions([...distinct.slice(0, 6), "/bugs"]);
    setPath(distinct[0] ?? "/bugs");
    setPicking(false);
    setError("");
    early.current = snapshot();
  }, [open]);
  const label = SEVERITIES.find((s) => s.key === severity)?.label ?? "Broken";
  async function submit() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const quick = new Promise<null>((resolve) => setTimeout(() => resolve(null), 600));
      const diagnostics =
        (await Promise.race([snapshot(), quick])) ??
        (await early.current?.catch(() => null)) ??
        null;
      submitBug({
        rid: bm.relationship?.relationship_id ?? "",
        uid: bm.session?.user.id ?? "",
        role: bm.relationship?.role ?? "wife",
        title,
        details,
        severity,
        where: { path, breadcrumb: breadcrumbFor(path) },
        photo,
        diagnostics,
        feature,
      });
      setTitle("");
      setDetails("");
      setSeverity("broken");
      setPhoto(null);
      onLogged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={feature ? "Request a feature" : "Log a bug"}
      eyebrow={feature ? "Tell us what you’d love" : "Tell us what misbehaved"}
    >
      <Field
        label="Title"
        value={title}
        onChange={setTitle}
        maxLength={TITLE_MAX}
        placeholder="e.g. My points flashed to 0"
      />
      <Field
        label={feature ? "Describe it (optional)" : "What happened (optional)"}
        value={details}
        onChange={setDetails}
        multiline
        maxLength={DETAILS_MAX}
        placeholder="What you tapped, what you expected, what you got instead…"
      />
      {!feature && (
      <Choice
        label="How bad is it?"
        choices={SEVERITIES.map((s) => s.label)}
        value={label}
        onChange={(v) => setSeverity(SEVERITIES.find((s) => s.label === v)?.key ?? "broken")}
      />
      )}
      <View className="gap-2">
        <Text className="text-h6">Where</Text>
        <View className="flex-row items-center gap-2 rounded-2xl border border-border bg-card py-2 pl-4 pr-2">
          <LucideIcon name="MapPin" className="h-4 w-4 text-tertiary" />
          <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
            {breadcrumbFor(path)}
          </Text>
          <SmallButton
            icon={picking ? "Check" : "Pencil"}
            label={picking ? "Done" : "Change"}
            accessibilityLabel={picking ? "Done choosing the screen" : "Change where it happened"}
            onPress={() => setPicking((x) => !x)}
          />
        </View>
        {picking && (
          <Choice
            label="Recent screens"
            choices={options}
            value={path}
            onChange={(v) => {
              setPath(v);
              setPicking(false);
            }}
            display={(v) => breadcrumbFor(v)}
          />
        )}
      </View>
      <AddPhoto value={photo} onChange={setPhoto} disabled={busy} label="Add a screenshot" />
      <Hint>
        Your device, app version, recent errors and last few screens are attached automatically —
        never passwords or private content.
      </Hint>
      <ErrorBox message={error} />
      <Action
        label={busy ? "Logging…" : "Log it"}
        icon="Bug"
        disabled={!title.trim() || busy}
        onPress={() => void submit()}
      />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// /bugs

export function BugsScreen() {
  const bm = useBM();
  const rec = useData("records");
  const { theme } = useTheme();
  const view = useBugQueue();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id;
  const everything = useMemo(
    () => bugEntries(rec.notes, view, rid, uid),
    [rec.notes, view, rid, uid],
  );
  const entries = useMemo(() => everything.filter((e) => e.status !== "fixed"), [everything]);
  const [filter, setFilter] = useState<Filter>("All");
  const [formOpen, setFormOpen] = useState(false);
  const [feature, setFeature] = useState(false);
  const [banner, setBanner] = useState("");
  const [copied, setCopied] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const list = useRef<FlatList<BugEntry>>(null);
  const pull = useAction();
  const { refresh } = bm;

  // A report reached the backend: pull it into the shared list.
  useEffect(() => {
    if (view.delivered) void refresh();
  }, [view.delivered, refresh]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(""), 4500);
    return () => clearTimeout(t);
  }, [banner]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(""), 4000);
    return () => clearTimeout(t);
  }, [copied]);

  const nameOf = useCallback(
    (id: string, r: Role) => (id && id === uid ? "You" : roleName(bm.relationship, r)),
    [uid, bm.relationship],
  );
  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      All: entries.length,
      Open: 0,
      "In progress": 0,
      Requests: entries.filter((e) => e.report.kind === "feature").length,
    };
    for (const e of entries) {
      if (e.status === "open") c.Open++;
      else if (e.status === "in_progress") c["In progress"]++;
    }
    return c;
  }, [entries]);
  const shown = useMemo(
    () =>
      filter === "Requests"
        ? entries.filter((e) => e.report.kind === "feature")
        : FILTER_STATUS[filter]
          ? entries.filter((e) => e.status === FILTER_STATUS[filter])
          : entries,
    [entries, filter],
  );
  async function copy() {
    const open = entries.filter((e) => e.status !== "fixed").length;
    try {
      await Clipboard.setStringAsync(
        openBugsText(entries, (e) => roleName(bm.relationship, e.report.role)),
      );
      setCopied(
        open
          ? "Copied " + plural(open, "open bug") + " to your clipboard."
          : "Nothing open — all clear.",
      );
    } catch {
      setCopied("Couldn’t reach the clipboard here. Try again.");
    }
  }
  const empty = entries.length === 0;
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        ref={list}
        data={rec.ready ? shown : []}
        extraData={expanded}
        keyExtractor={(e) => e.id}
        showsVerticalScrollIndicator={false}
        onRefresh={() =>
          void pull.run(async () => {
            void flush(true);
            await bm.refresh();
          })
        }
        refreshing={pull.busy}
        contentContainerClassName="pt-3 px-5 pb-12 gap-3 w-full max-w-2xl self-center"
        ListHeaderComponent={
          <View className="mb-2 gap-4">
            <Heading
              eyebrow="Behind the scenes"
              title="Bug log"
              subtitle="Something misbehaving? Log it in seconds. You both see every report here; once it’s fixed it leaves the log."
            />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Action
                  label="Log a bug"
                  icon="Plus"
                  onPress={() => {
                    setFeature(false);
                    setFormOpen(true);
                  }}
                />
              </View>
              <View className="flex-1">
                <Action
                  label="Feature request"
                  icon="Lightbulb"
                  secondary
                  onPress={() => {
                    setFeature(true);
                    setFormOpen(true);
                  }}
                />
              </View>
            </View>
            {!!banner && (
              <View
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                className="flex-row items-center gap-3 rounded-2xl border border-success/40 bg-success/10 px-4 py-3"
              >
                <LucideIcon name="CircleCheck" className="h-5 w-5 text-success" />
                <Text className="flex-1 text-h6 text-foreground">{banner}</Text>
              </View>
            )}
            {!empty && (
              <>
                <Choice
                  label="Show"
                  choices={[...FILTERS]}
                  value={filter}
                  onChange={(v) => setFilter(v as Filter)}
                  display={(v) => v + " · " + counts[v as Filter]}
                />
                <View className="flex-row flex-wrap items-center gap-3">
                  <SmallButton
                    icon="ClipboardCopy"
                    label="Copy open bugs"
                    onPress={() => void copy()}
                  />
                  {!!copied && (
                    <Text
                      accessibilityLiveRegion="polite"
                      className="flex-1 text-caption text-success"
                    >
                      {copied}
                    </Text>
                  )}
                </View>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          !rec.ready ? (
            <Loading error={rec.error} onRetry={rec.retry} />
          ) : empty ? (
            <View className="items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-10">
              <View className="h-14 w-14 items-center justify-center rounded-full border border-primary/30 bg-secondary">
                <LucideIcon name="Bug" className="h-6 w-6 text-secondary-foreground" />
              </View>
              <Eyebrow>All quiet</Eyebrow>
              <Text className="text-center text-h4">
                {everything.length ? "Everything’s fixed" : "Nothing logged yet"}
              </Text>
              <Hint>
                When something misbehaves, tap Log a bug. It takes seconds and captures the details
                for you.
              </Hint>
            </View>
          ) : (
            <View className="items-center gap-2 py-8">
              <Hint>{"Nothing " + filter.toLowerCase() + " right now."}</Hint>
            </View>
          )
        }
        ListFooterComponent={
          view.queue.some((q) => q.uid === uid) ? (
            <View className="mt-2 flex-row items-center justify-center gap-2">
              <ActivityIndicator size="small" color={theme.colors.mutedForeground} />
              <Text className="text-caption text-muted-foreground">
                Reports on this device keep retrying until they’re safely in the log.
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <BugCard
            entry={item}
            open={!!expanded[item.id]}
            onToggle={() => setExpanded((x) => ({ ...x, [item.id]: !x[item.id] }))}
            nameOf={nameOf}
            onChanged={() => void refresh()}
          />
        )}
      />
      <LogBugSheet
        open={formOpen}
        feature={feature}
        onClose={() => setFormOpen(false)}
        onLogged={() => {
          setFormOpen(false);
          setFilter("All");
          setBanner(
            feature
              ? "Request logged — thank you. It’s at the top of the log."
              : "Bug logged — thank you. It’s at the top of the log.",
          );
          list.current?.scrollToOffset({ offset: 0, animated: true });
        }}
      />
    </SafeAreaView>
  );
}
