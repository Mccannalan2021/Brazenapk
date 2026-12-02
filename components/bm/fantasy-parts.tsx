import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { Action, ErrorBox, Field, Hint, Sheet, Text, formatWhen, useAction, plural } from "./ui";
import { memberName, type Relationship } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  LIMITS,
  addComment,
  addOption,
  commentsFor,
  deleteComment,
  deleteOption,
  picksIn,
  readableInk,
  type CommentTarget,
  type JournalComment,
  type JournalMenu,
  type MenuCategory,
  type Role,
  type Scene,
} from "~/lib/bm/fantasy";

/** Each partner's ink, adjusted only as much as needed to read well on a card in this theme. */
export function useInks(menu: JournalMenu | null) {
  const { theme } = useTheme();
  return useMemo(() => {
    const surface = String(theme.colors.card ?? theme.colors.background);
    const pick = (role: Role) => readableInk(menu?.inks?.[role] ?? "#C2185B", surface);
    return { husband: pick("husband"), wife: pick("wife") } as Record<Role, string>;
  }, [menu, theme]);
}

export function authorName(rel: Relationship | null, id: string | null, role: Role) {
  if (id) {
    const name = memberName(rel, id);
    if (name !== "Member") return name;
  }
  return role === "husband" ? husbandTitle(rel) : wifeTitle(rel);
}

/** Card with a stripe in the author's ink. */
export function InkCard({
  ink,
  children,
  onPress,
  label,
}: {
  ink: string;
  children: React.ReactNode;
  onPress?: () => void;
  label?: string;
}) {
  const body = (
    <View className="flex-row overflow-hidden rounded-2xl border border-border bg-card">
      <View className="w-[5px]" style={{ backgroundColor: ink }} />
      <View className="flex-1 gap-3 p-5">{children}</View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="rounded-2xl active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      {body}
    </Pressable>
  );
}

export function AuthorLine({
  name,
  ink,
  when,
  edited,
}: {
  name: string;
  ink: string;
  when: string;
  edited?: boolean;
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: ink }} />
      <Text className="text-h6" style={{ color: ink }}>
        {name}
      </Text>
      <Text className="text-caption text-muted-foreground">
        {formatWhen(when) + (edited ? " · edited" : "")}
      </Text>
    </View>
  );
}

/** One line per menu that has picks, e.g. "🔥 Massage · Oral". */
export function SceneSummary({
  scene,
  categories,
  ink,
}: {
  scene: Scene;
  categories: MenuCategory[];
  ink?: string;
}) {
  const rows = categories
    .map((c) => ({ c, picks: picksIn(scene, c.key) }))
    .filter((x) => x.picks.length);
  if (!rows.length) return null;
  return (
    <View className="gap-1.5">
      {rows.map(({ c, picks }) => (
        <View key={c.key} className="flex-row gap-2">
          <Text accessibilityLabel={c.label} className="text-body leading-6">
            {c.emoji}
          </Text>
          <Text className="flex-1 text-body leading-6" style={ink ? { color: ink } : undefined}>
            {picks.join(" · ")}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Stars({
  value,
  onChange,
  color,
  label,
  size = "h-6 w-6",
}: {
  value: number | null;
  onChange?: (v: number | null) => void;
  color: string;
  label: string;
  size?: string;
}) {
  return (
    <View
      className="flex-row items-center gap-1"
      accessibilityLabel={label + ": " + (value ? value + " of 5" : "not rated")}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const on = !!value && n <= value;
        const star = (
          <LucideIcon
            name="Star"
            className={size + (on ? "" : " text-muted-foreground")}
            color={on ? color : undefined}
            fill={on ? color : "transparent"}
          />
        );
        if (!onChange) return <View key={n}>{star}</View>;
        return (
          <Pressable
            key={n}
            accessibilityRole="button"
            accessibilityLabel={label + " " + n + " of 5"}
            accessibilityState={{ selected: value === n }}
            hitSlop={6}
            onPress={() => onChange(value === n ? null : n)}
            className="p-1 rounded-full web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            {star}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A drop-down for one scene menu. Opens a sheet with the backend's options plus the couple's own;
 * anything typed into "Add your own" is saved to the shared menu for next time.
 */
export function SceneMenu({
  category,
  value,
  onChange,
  onMenuChanged,
}: {
  category: MenuCategory;
  value: string[];
  onChange: (v: string[]) => void;
  onMenuChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const a = useAction();
  const selected = new Set(value.map((v) => v.toLowerCase()));
  // Keep saved picks visible even if they were typed once or removed from the shared menu.
  const known = new Set(category.options.map((o) => o.label.toLowerCase()));
  const options = [
    ...value
      .filter((v) => !known.has(v.toLowerCase()))
      .map((label) => ({ id: null, label, custom: false })),
    ...category.options,
  ];
  function toggle(label: string) {
    const on = selected.has(label.toLowerCase());
    if (!category.multi) {
      onChange(on ? [] : [label]);
      if (!on) setOpen(false);
      return;
    }
    if (on) onChange(value.filter((v) => v.toLowerCase() !== label.toLowerCase()));
    else if (value.length >= 12) a.setMessage("That’s the 12-pick limit for this menu.");
    else onChange([...value, label]);
  }
  async function add() {
    const label = custom.trim();
    if (!label) throw new Error("Type an option first.");
    await addOption(category.key, label);
    await onMenuChanged();
    setCustom("");
    if (!selected.has(label.toLowerCase())) toggle(label);
  }
  return (
    <View className="gap-2">
      <Text className="text-h6">{category.emoji + "  " + category.label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          category.label + ": " + (value.length ? value.join(", ") : "nothing chosen") + ". Change"
        }
        onPress={() => setOpen(true)}
        className="min-h-12 flex-row items-center gap-3 rounded-2xl border border-input bg-card px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <Text
          className={"flex-1 text-body leading-6" + (value.length ? "" : " text-muted-foreground")}
          numberOfLines={2}
        >
          {value.length ? value.join(" · ") : category.multi ? "Choose any…" : "Choose one…"}
        </Text>
        <LucideIcon name="ChevronDown" className="h-4 w-4 text-muted-foreground" />
      </Pressable>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        eyebrow={category.multi ? "Pick as many as you like" : "Pick one"}
        title={category.emoji + "  " + category.label}
      >
        <View className="overflow-hidden rounded-2xl border border-border bg-card">
          {options.map((o, i) => {
            const on = selected.has(o.label.toLowerCase());
            return (
              <View
                key={(o.id ?? "") + o.label}
                className={"flex-row items-center" + (i ? " border-t border-border" : "")}
              >
                <Pressable
                  accessibilityRole={category.multi ? "checkbox" : "radio"}
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={o.label}
                  onPress={() => toggle(o.label)}
                  className="min-h-12 flex-1 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
                >
                  <View
                    className={
                      "h-5 w-5 items-center justify-center border " +
                      (category.multi ? "rounded-md " : "rounded-full ") +
                      (on ? "border-primary bg-primary" : "border-input")
                    }
                  >
                    {on && (
                      <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />
                    )}
                  </View>
                  <Text className="flex-1 text-body">{o.label}</Text>
                  {o.custom && <Text className="text-caption text-tertiary">Ours</Text>}
                </Pressable>
                {o.custom && !!o.id && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={"Remove " + o.label + " from the shared menu"}
                    hitSlop={8}
                    disabled={a.busy}
                    onPress={() =>
                      void a.run(async () => {
                        await deleteOption(o.id as string);
                        await onMenuChanged();
                      })
                    }
                    className="px-4 py-3"
                  >
                    <LucideIcon name="Trash2" className="h-4 w-4 text-muted-foreground" />
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
        <Field
          label="Add your own"
          value={custom}
          onChange={setCustom}
          maxLength={60}
          placeholder={"Something not on the list"}
        />
        <Hint>Your own options are saved to the menu for both of you.</Hint>
        <ErrorBox message={a.error} />
        {!!a.message && <Hint>{a.message}</Hint>}
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Action
              label={a.busy ? "Adding…" : "Add"}
              icon="Plus"
              secondary
              disabled={a.busy || !custom.trim()}
              onPress={() => void a.run(add)}
            />
          </View>
          <View className="flex-1">
            <Action label="Done" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Sheet>
    </View>
  );
}

/** A comment thread under a fantasy, recap or note, each comment in its author's ink. */
export function CommentThread({
  target,
  comments,
  inks,
  relationship,
  me,
  onChanged,
}: {
  target: CommentTarget;
  comments: JournalComment[];
  inks: Record<Role, string>;
  relationship: Relationship | null;
  me: string | undefined;
  onChanged: () => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const a = useAction();
  const thread = commentsFor(comments, target);
  return (
    <View className="gap-3">
      {thread.length ? (
        thread.map((c) => (
          <View
            key={c.id}
            className="gap-1 border-l-2 pl-3"
            style={{ borderColor: inks[c.author_role] }}
          >
            <AuthorLine
              name={authorName(relationship, c.author_id, c.author_role)}
              ink={inks[c.author_role]}
              when={c.created_at}
            />
            <Text className="text-body leading-6" style={{ color: inks[c.author_role] }}>
              {c.body}
            </Text>
            {c.author_id === me && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete my comment"
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await deleteComment(c.id);
                    await onChanged();
                  })
                }
                hitSlop={8}
                className="self-start"
              >
                <Text className="text-caption text-muted-foreground underline">Delete</Text>
              </Pressable>
            )}
          </View>
        ))
      ) : (
        <Hint>No comments yet.</Hint>
      )}
      <Field
        label="Add a comment"
        value={draft}
        onChange={setDraft}
        multiline
        maxLength={LIMITS.comment}
        placeholder="Say something sweet (or wicked)…"
      />
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Posting…" : "Post comment"}
        icon="MessageCircle"
        secondary
        disabled={a.busy || !draft.trim()}
        onPress={() =>
          void a.run(async () => {
            await addComment(target, draft.trim());
            setDraft("");
            await onChanged();
          })
        }
      />
    </View>
  );
}

/** Small "💬 3" style button that opens a thread in a sheet. */
export function CommentsButton({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? plural(count, "comment") + ". Open" : "Add a comment"}
      onPress={onPress}
      hitSlop={6}
      className="flex-row items-center gap-1.5 self-start rounded-full border border-border px-3 py-1.5 active:bg-muted web:hover:bg-muted"
    >
      <LucideIcon name="MessageCircle" className="h-4 w-4 text-muted-foreground" />
      <Text className="text-caption text-muted-foreground">
        {count ? count + (count === 1 ? " comment" : " comments") : "Comment"}
      </Text>
    </Pressable>
  );
}
