import React, { useCallback, useEffect, useState } from "react";
import { AppState, FlatList, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  Action,
  BackBar,
  Busy,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Glow,
  Heading,
  Hint,
  Page,
  Sheet,
  Text,
  useAction,
} from "./ui";
import {
  AuthorLine,
  CommentThread,
  CommentsButton,
  InkCard,
  SceneMenu,
  SceneSummary,
  authorName,
  useInks,
} from "./fantasy-parts";
import { useBM, type Relationship } from "~/lib/bm/provider";
import {
  EMPTY_SCENE,
  LIMITS,
  commentsFor,
  deleteEntry,
  deleteNote,
  picksIn,
  saveEntry,
  saveNote,
  sceneOf,
  setInk,
  useFantasyJournal,
  type CommentTarget,
  type FantasyEntry,
  type JournalNote,
  type MenuCategory,
  type MenuKey,
  type Role,
  type Scene,
} from "~/lib/bm/fantasy";

const TABS = ["fantasies", "notes"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  fantasies: "Fantasies",
  notes: "Notes",
};
/** A new fantasy started from the library (contract B8 "Save to Fantasy"). */
type Draft = { title: string; body: string; scene: Scene };
type View_ = { kind: "list" } | { kind: "entry"; entry: FantasyEntry | null; draft?: Draft };

const other = (role: Role): Role => (role === "husband" ? "wife" : "husband");
/** The member's display name for a role, falling back to their title. */
function roleName(rel: Relationship | null, role: Role) {
  const member = rel?.members?.find((m) => m.role === role);
  return authorName(rel, member?.user_id ?? null, role);
}

const INTRO = "Dream it up, write it down, relive it. Each of you writes in your own ink.";

/**
 * The fantasy journal (Fantasies / Notes via `?tab=`). With `header` (inside the Diary) the header
 * renders first and the screen's own big title gives way to its intro; the inner tab is mirrored
 * into the URL so inbox links always land on the right list. Post-sex recaps were retired on
 * 2026-10-24: old `?tab=recaps` links open Fantasies, and saved recaps stay in Raw Entries.
 */
export function FantasyScreen({ header }: { header?: React.ReactNode } = {}) {
  const bm = useBM();
  const params = useLocalSearchParams<{ tab?: string; prefill?: string }>();
  const rid = bm.relationship?.relationship_id;
  const me = bm.session?.user.id;
  const journal = useFantasyJournal(rid);
  const { data, reload } = journal;
  const inks = useInks(data.menu);
  const [tab, setTab] = useState<Tab>(
    TABS.includes(params.tab as Tab) ? (params.tab as Tab) : "fantasies",
  );
  const [view, setView] = useState<View_>({ kind: "list" });
  function chooseTab(next: Tab) {
    setTab(next);
    if (header && params.tab !== next) router.setParams({ tab: next });
  }
  const [thread, setThread] = useState<CommentTarget | null>(null);
  const [inkOpen, setInkOpen] = useState(false);
  useEffect(() => {
    if (TABS.includes(params.tab as Tab)) {
      setTab(params.tab as Tab);
      setView({ kind: "list" });
    }
  }, [params.tab]);
  // "Save to Fantasy" from the library: a new fantasy, filled in; nothing saves until Add.
  useEffect(() => {
    if (!params.prefill) return;
    const draft = draftFrom(params.prefill);
    router.setParams({ prefill: undefined });
    if (draft) setView({ kind: "entry", entry: null, draft });
  }, [params.prefill]);
  useFocusEffect(
    useCallback(() => {
      void reload();
      const timer = setInterval(() => void reload(), 30000);
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") void reload();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [reload]),
  );
  const refresh = useCallback(async () => {
    await Promise.all([reload(), bm.refresh()]);
  }, [reload, bm]);

  if (!bm.relationship?.partner_joined)
    return (
      <Page>
        {header ?? <Heading title="Fantasy journal" icon="Feather" />}
        <Card>
          <Text className="text-h3">Better with two.</Text>
          <Hint>Link with your partner first. The journal is shared between the two of you.</Hint>
        </Card>
      </Page>
    );
  if (journal.loading && !data.menu)
    return (
      <Page>
        {header}
        <Busy />
      </Page>
    );
  if (!data.menu)
    return (
      <Page>
        {header ?? <Heading title="Fantasy journal" icon="Feather" />}
        <ErrorBox message={journal.error || "The journal couldn’t be opened."} />
        <Action label="Try again" onPress={() => void reload()} />
      </Page>
    );
  const menu = data.menu;
  const myRole = menu.my_role;

  if (view.kind === "entry")
    return (
      <EntryForm
        entry={view.entry}
        draft={view.draft}
        categories={menu.categories.filter((c) => c.entries)}
        ink={inks[myRole]}
        onMenuChanged={reload}
        onDone={async (message) => {
          await refresh();
          setView({ kind: "list" });
          if (message) chooseTab("fantasies");
        }}
      />
    );
  const items: (FantasyEntry | JournalNote)[] = tab === "fantasies" ? data.entries : data.notes;
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        refreshing={journal.loading}
        onRefresh={() => void refresh()}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={
          (header ? "pt-6" : "pt-3") + " px-5 pb-12 gap-4 w-full max-w-2xl self-center"
        }
        ListHeaderComponent={
          <View className="gap-4">
            {header ?? (
              <Heading title="Fantasy journal" eyebrow="Just between you two" subtitle={INTRO} />
            )}
            {!!header && <Hint>{INTRO}</Hint>}
            <InkLegend
              inks={inks}
              myRole={myRole}
              names={{
                husband: roleName(bm.relationship, "husband"),
                wife: roleName(bm.relationship, "wife"),
              }}
              onChange={() => setInkOpen(true)}
            />
            <Choice
              label="Fantasy journal"
              row
              choices={[...TABS]}
              value={tab}
              onChange={(v) => chooseTab(v as Tab)}
              display={(v) => TAB_LABEL[v as Tab]}
            />
            <ErrorBox message={journal.error} />
            {tab === "fantasies" && (
              <Action
                label="Write a fantasy"
                icon="Feather"
                onPress={() => setView({ kind: "entry", entry: null })}
              />
            )}
            {tab === "notes" && <NoteComposer onSaved={reload} ink={inks[myRole]} />}
          </View>
        }
        ListEmptyComponent={
          <Card>
            <Text className="text-h3">
              {tab === "fantasies" ? "A blank page, waiting." : "No notes yet."}
            </Text>
            <Hint>
              {tab === "fantasies"
                ? "Set the scene with the menus — where, who, the words, the acts, the positions — then write the rest in your own words."
                : "Leave a little message for your partner. They’ll see it in your ink."}
            </Hint>
          </Card>
        }
        renderItem={({ item }) =>
          tab === "fantasies" ? (
            <EntryCard
              entry={item as FantasyEntry}
              categories={menu.categories.filter((c) => c.entries)}
              ink={inks[(item as FantasyEntry).author_role]}
              mine={(item as FantasyEntry).author_id === me}
              comments={commentsFor(data.comments, { type: "entry", id: item.id }).length}
              onComments={() => setThread({ type: "entry", id: item.id })}
              onEdit={() => setView({ kind: "entry", entry: item as FantasyEntry })}
              onDeleted={refresh}
            />
          ) : (
            <NoteCard
              note={item as JournalNote}
              ink={inks[(item as JournalNote).author_role]}
              mine={(item as JournalNote).author_id === me}
              comments={commentsFor(data.comments, { type: "note", id: item.id }).length}
              onComments={() => setThread({ type: "note", id: item.id })}
              onChanged={reload}
            />
          )
        }
      />
      <Sheet
        open={!!thread}
        onClose={() => setThread(null)}
        eyebrow="Comments"
        title={thread?.type === "note" ? "On this note" : "On this fantasy"}
      >
        {!!thread && (
          <CommentThread
            target={thread}
            comments={data.comments}
            inks={inks}
            relationship={bm.relationship}
            me={me}
            onChanged={reload}
          />
        )}
      </Sheet>
      <InkSheet
        open={inkOpen}
        onClose={() => setInkOpen(false)}
        palette={menu.ink_palette}
        mine={menu.inks[myRole]}
        partners={menu.inks[other(myRole)]}
        onSaved={reload}
      />
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Ink                                                                                         */
/* ------------------------------------------------------------------------------------------ */
function InkLegend({
  inks,
  myRole,
  names,
  onChange,
}: {
  inks: Record<Role, string>;
  myRole: Role;
  names: Record<Role, string>;
  onChange: () => void;
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
      {(["husband", "wife"] as const).map((role) => (
        <View key={role} className="flex-row items-center gap-2">
          <View className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: inks[role] }} />
          <Text className="text-h6" style={{ color: inks[role] }}>
            {names[role] + (role === myRole ? " (you)" : "")}
          </Text>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Change my ink colour"
        onPress={onChange}
        hitSlop={8}
        className="ml-auto flex-row items-center gap-1 rounded-full py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <Text className="text-h6 text-secondary-foreground">My ink</Text>
      </Pressable>
    </View>
  );
}

function InkSheet({
  open,
  onClose,
  palette,
  mine,
  partners,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  palette: string[];
  mine: string;
  partners: string;
  onSaved: () => Promise<void>;
}) {
  const a = useAction();
  const [hex, setHex] = useState("");
  async function pick(color: string) {
    await setInk(color);
    await onSaved();
    setHex("");
    a.setMessage("Your ink is updated everywhere you’ve written.");
  }
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Your colour" title="Choose your ink">
      <Hint>Everything you write shows in this colour. Your partner picks their own.</Hint>
      <View className="flex-row flex-wrap gap-3">
        {palette.map((color) => {
          const taken = color.toUpperCase() === partners.toUpperCase();
          const current = color.toUpperCase() === mine.toUpperCase();
          return (
            <Pressable
              key={color}
              accessibilityRole="button"
              accessibilityLabel={
                "Ink " + color + (current ? ", current" : "") + (taken ? ", your partner’s" : "")
              }
              accessibilityState={{ selected: current, disabled: taken }}
              disabled={taken || a.busy}
              onPress={() => void a.run(() => pick(color))}
              className={
                "h-12 w-12 items-center justify-center rounded-full border-2 " +
                (current ? "border-foreground" : "border-transparent") +
                (taken ? " opacity-30" : "")
              }
            >
              <View className="h-9 w-9 rounded-full" style={{ backgroundColor: color }} />
            </Pressable>
          );
        })}
      </View>
      <Field
        label="Or a custom colour"
        value={hex}
        onChange={setHex}
        maxLength={7}
        placeholder="#AA3366"
      />
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
      <Action
        label={a.busy ? "Saving…" : "Use this colour"}
        secondary
        disabled={a.busy || !hex.trim()}
        onPress={() =>
          void a.run(async () => {
            const value = hex.trim().startsWith("#") ? hex.trim() : "#" + hex.trim();
            if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Use a colour like #AA3366.");
            await pick(value);
          })
        }
      />
    </Sheet>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Fantasies                                                                                   */
/* ------------------------------------------------------------------------------------------ */
function SceneMenus({
  categories,
  scene,
  setScene,
  onMenuChanged,
}: {
  categories: MenuCategory[];
  scene: Scene;
  setScene: (s: Scene) => void;
  onMenuChanged: () => Promise<void>;
}) {
  function set(key: MenuKey, value: string[]) {
    setScene(
      key === "location" ? { ...scene, location: value[0] ?? null } : { ...scene, [key]: value },
    );
  }
  return (
    <>
      {categories.map((c) => (
        <SceneMenu
          key={c.key}
          category={c}
          value={picksIn(scene, c.key)}
          onChange={(v) => set(c.key, v)}
          onMenuChanged={onMenuChanged}
        />
      ))}
    </>
  );
}

/** The library's fantasy prefill (title, body, the idea pre-picked under Acts or Positions). */
function draftFrom(json: string): Draft | null {
  try {
    const x = JSON.parse(json) as Record<string, unknown>;
    const list = (v: unknown) =>
      Array.isArray(v) ? v.filter((i): i is string => typeof i === "string").slice(0, 12) : [];
    return {
      title: String(x.title ?? "").slice(0, LIMITS.title),
      body: String(x.body ?? "").slice(0, LIMITS.body),
      scene: {
        ...EMPTY_SCENE,
        people: list(x.people),
        words: list(x.words),
        acts: list(x.acts),
        positions: list(x.positions),
      },
    };
  } catch {
    return null;
  }
}

function EntryForm({
  entry,
  draft,
  categories,
  ink,
  onMenuChanged,
  onDone,
}: {
  entry: FantasyEntry | null;
  draft?: Draft;
  categories: MenuCategory[];
  ink: string;
  onMenuChanged: () => Promise<void>;
  onDone: (message?: string) => Promise<void>;
}) {
  const a = useAction();
  const [title, setTitle] = useState(entry?.title ?? draft?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? draft?.body ?? "");
  const [scene, setScene] = useState<Scene>(entry ? sceneOf(entry) : (draft?.scene ?? EMPTY_SCENE));
  return (
    <Page>
      <Heading
        eyebrow="Set the scene"
        title={entry ? "Edit your fantasy" : "A new fantasy"}
        subtitle="Pick from the menus, then tell the story your way."
      />
      <Field
        label="Title"
        value={title}
        onChange={setTitle}
        maxLength={LIMITS.title}
        placeholder="Name this fantasy"
      />
      <SceneMenus
        categories={categories}
        scene={scene}
        setScene={setScene}
        onMenuChanged={onMenuChanged}
      />
      <Field
        label="The story"
        value={body}
        onChange={setBody}
        multiline
        maxLength={LIMITS.body}
        placeholder="It starts when…"
      />
      {(!!title.trim() || !!body.trim()) && (
        <View className="gap-1 rounded-2xl border border-border bg-card p-4">
          <Eyebrow>Preview in your ink</Eyebrow>
          {!!title.trim() && (
            <Text className="text-h4" style={{ color: ink }}>
              {title.trim()}
            </Text>
          )}
          {!!body.trim() && (
            <Text className="text-body leading-6" style={{ color: ink }} numberOfLines={4}>
              {body.trim()}
            </Text>
          )}
        </View>
      )}
      <Hint>
        A fantasy is something to talk about, never a promise or consent. Your partner can comment;
        only you can edit it.
      </Hint>
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Saving…" : entry ? "Save changes" : "Add to our journal"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            await saveEntry(entry?.id ?? null, { title, body }, scene);
            await onDone("saved");
          })
        }
      />
      <Action label="Cancel" secondary disabled={a.busy} onPress={() => void onDone()} />
    </Page>
  );
}

function EntryCard({
  entry,
  categories,
  ink,
  mine,
  comments,
  onComments,
  onEdit,
  onDeleted,
}: {
  entry: FantasyEntry;
  categories: MenuCategory[];
  ink: string;
  mine: boolean;
  comments: number;
  onComments: () => void;
  onEdit: () => void;
  onDeleted: () => Promise<void>;
}) {
  const bm = useBM();
  const a = useAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <InkCard ink={ink}>
      <AuthorLine
        name={authorName(bm.relationship, entry.author_id, entry.author_role)}
        ink={ink}
        when={entry.created_at}
        edited={entry.updated_at !== entry.created_at}
      />
      {!!entry.title && (
        <Text className="text-h3" style={{ color: ink }}>
          {entry.title}
        </Text>
      )}
      <SceneSummary scene={sceneOf(entry)} categories={categories} />
      {!!entry.body && (
        <Text className="text-body leading-6" style={{ color: ink }}>
          {entry.body}
        </Text>
      )}
      <View className="flex-row flex-wrap items-center gap-3">
        <CommentsButton count={comments} onPress={onComments} />
        {mine && !confirm && (
          <>
            <TextLink label="Edit" onPress={onEdit} />
            <TextLink label="Delete" onPress={() => setConfirm(true)} />
          </>
        )}
      </View>
      {confirm && (
        <ConfirmRow
          question="Delete this fantasy and its comments?"
          busy={a.busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() =>
            void a.run(async () => {
              await deleteEntry(entry.id);
              await onDeleted();
            })
          }
        />
      )}
      <ErrorBox message={a.error} />
    </InkCard>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Notes                                                                                       */
/* ------------------------------------------------------------------------------------------ */
function NoteComposer({ onSaved, ink }: { onSaved: () => Promise<void>; ink: string }) {
  const a = useAction();
  const [body, setBody] = useState("");
  return (
    <View className="gap-3">
      <Field
        label="Write a note"
        value={body}
        onChange={setBody}
        multiline
        maxLength={LIMITS.note}
        placeholder="Thinking about you…"
      />
      {!!body.trim() && (
        <Text className="text-caption" style={{ color: ink }}>
          Posts in your ink
        </Text>
      )}
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Posting…" : "Post note"}
        icon="Send"
        disabled={a.busy || !body.trim()}
        onPress={() =>
          void a.run(async () => {
            await saveNote(null, body);
            setBody("");
            await onSaved();
          })
        }
      />
    </View>
  );
}

function NoteCard({
  note,
  ink,
  mine,
  comments,
  onComments,
  onChanged,
}: {
  note: JournalNote;
  ink: string;
  mine: boolean;
  comments: number;
  onComments: () => void;
  onChanged: () => Promise<void>;
}) {
  const bm = useBM();
  const a = useAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.body);
  const [confirm, setConfirm] = useState(false);
  return (
    <InkCard ink={ink}>
      <AuthorLine
        name={authorName(bm.relationship, note.author_id, note.author_role)}
        ink={ink}
        when={note.created_at}
        edited={note.updated_at !== note.created_at}
      />
      {editing ? (
        <>
          <Field
            label="Edit note"
            value={draft}
            onChange={setDraft}
            multiline
            maxLength={LIMITS.note}
          />
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Action
                label={a.busy ? "Saving…" : "Save"}
                disabled={a.busy || !draft.trim()}
                onPress={() =>
                  void a.run(async () => {
                    await saveNote(note.id, draft);
                    await onChanged();
                    setEditing(false);
                  })
                }
              />
            </View>
            <View className="flex-1">
              <Action
                label="Cancel"
                secondary
                disabled={a.busy}
                onPress={() => {
                  setDraft(note.body);
                  setEditing(false);
                }}
              />
            </View>
          </View>
        </>
      ) : (
        <Text className="text-body leading-6" style={{ color: ink }}>
          {note.body}
        </Text>
      )}
      {!editing && (
        <View className="flex-row flex-wrap items-center gap-3">
          <CommentsButton count={comments} onPress={onComments} />
          {mine && !confirm && (
            <>
              <TextLink
                label="Edit"
                onPress={() => {
                  setDraft(note.body);
                  setEditing(true);
                }}
              />
              <TextLink label="Delete" onPress={() => setConfirm(true)} />
            </>
          )}
        </View>
      )}
      {confirm && (
        <ConfirmRow
          question="Delete this note and its comments?"
          busy={a.busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() =>
            void a.run(async () => {
              await deleteNote(note.id);
              await onChanged();
            })
          }
        />
      )}
      <ErrorBox message={a.error} />
    </InkCard>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Small pieces                                                                                */
/* ------------------------------------------------------------------------------------------ */
function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      className="rounded-full px-1 py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <Text className="text-h6 text-secondary-foreground">{label}</Text>
    </Pressable>
  );
}

function ConfirmRow({
  question,
  busy,
  onCancel,
  onConfirm,
}: {
  question: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <View className="gap-3 rounded-2xl border border-destructive/40 p-4">
      <Text className="text-body leading-6">{question}</Text>
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Action
            label={busy ? "Deleting…" : "Delete"}
            danger
            disabled={busy}
            onPress={onConfirm}
          />
        </View>
        <View className="flex-1">
          <Action label="Keep it" secondary disabled={busy} onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}
