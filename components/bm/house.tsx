import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  MenuGroup,
  Meta,
  Page,
  Section,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  DIFFICULTIES,
  type Difficulty,
  type HouseSettings,
  type PenanceTier,
  suggestedPoints,
  useHouse,
} from "~/lib/bm/house";
import {
  RULE_BODY_MAX,
  RULE_CATEGORIES,
  RULE_STATUS,
  RULE_TITLE_MAX,
  type RuleRow,
  type RuleStatus,
  useHouseRules,
} from "~/lib/bm/house-rules";
import { R, to } from "~/lib/bm/routes";

const CATEGORY_ICON: Record<string, IconName> = {
  Posture: "PersonStanding",
  Attire: "Shirt",
  Greetings: "Sunrise",
  Bedtime: "Moon",
  Speech: "MessageCircle",
  Service: "HandHeart",
  Rituals: "Repeat",
};
const STATUS_LABEL: Record<RuleStatus, string> = {
  active: "Active",
  draft: "Draft",
  archived: "Archived",
};

/** Reads a number field; throws a friendly message when it's out of range. */
function readNumber(raw: string, label: string, min: number, max: number, whole = true) {
  const n = Number(raw.replace(",", ".").trim());
  if (!raw.trim() || !Number.isFinite(n))
    throw new Error(label + " needs a number.");
  if (whole && !Number.isInteger(n)) throw new Error(label + " needs a whole number.");
  if (n < min || n > max) throw new Error(label + " must be between " + min + " and " + max + ".");
  return n;
}

const PILL: Record<RuleStatus, { box: string; text: string }> = {
  active: { box: "border-success/50 bg-success/10", text: "text-success" },
  draft: { box: "border-tertiary/50 bg-tertiary/10", text: "text-tertiary" },
  archived: { box: "border-border bg-muted", text: "text-muted-foreground" },
};

function StatusPill({ status }: { status: RuleStatus }) {
  return (
    <View className={"rounded-full border px-2.5 py-0.5 " + PILL[status].box}>
      <Text className={"text-caption " + PILL[status].text}>{STATUS_LABEL[status]}</Text>
    </View>
  );
}

function RuleCard({
  row,
  canEdit,
  busy,
  onEdit,
  onStatus,
}: {
  row: RuleRow;
  canEdit: boolean;
  busy: boolean;
  onEdit: () => void;
  onStatus: (s: RuleStatus) => void;
}) {
  const { data, note } = row;
  return (
    <Card>
      <View className="flex-row items-start gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full border border-primary/30 bg-secondary">
          <LucideIcon
            name={CATEGORY_ICON[data.category] ?? "ScrollText"}
            className="h-5 w-5 text-secondary-foreground"
          />
        </View>
        <View className="flex-1 gap-1.5">
          <Text quote={"House rules › " + data.category} className="text-h5">
            {data.title}
          </Text>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Meta icon="Tag" text={data.category} />
            {canEdit && <StatusPill status={data.status} />}
          </View>
        </View>
      </View>
      {!!data.body && (
        <Text quote={"House rules › " + data.title} className="text-body leading-6">
          {data.body}
        </Text>
      )}
      <Text className="text-caption text-muted-foreground">
        {(data.status === "active" ? "In force · updated " : "Updated ") +
          formatWhen(note.updated_at || note.created_at)}
      </Text>
      {canEdit && (
        <View className="flex-row flex-wrap gap-2">
          <SmallButton icon="Pencil" label="Edit" disabled={busy} onPress={onEdit} />
          {data.status === "draft" && (
            <SmallButton
              icon="Gavel"
              label="Make it law"
              disabled={busy}
              onPress={() => onStatus("active")}
            />
          )}
          {data.status === "active" && (
            <SmallButton
              icon="PencilLine"
              label="Back to draft"
              disabled={busy}
              onPress={() => onStatus("draft")}
            />
          )}
          {data.status !== "archived" ? (
            <SmallButton
              icon="Archive"
              label="Archive"
              disabled={busy}
              onPress={() => onStatus("archived")}
            />
          ) : (
            <SmallButton
              icon="ArchiveRestore"
              label="Restore as draft"
              disabled={busy}
              onPress={() => onStatus("draft")}
            />
          )}
        </View>
      )}
    </Card>
  );
}

function RuleForm({
  row,
  busy,
  onSave,
  onCancel,
}: {
  row: RuleRow | null;
  busy: boolean;
  onSave: (r: { title: string; body: string; category: string; status: RuleStatus }) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(row?.data.title ?? "");
  const [body, setBody] = useState(row?.data.body ?? "");
  const [category, setCategory] = useState(
    row && RULE_CATEGORIES.includes(row.data.category) ? row.data.category : "Other",
  );
  const submit = (status: RuleStatus) => onSave({ title, body, category, status });
  return (
    <>
      <Field
        label="The rule"
        value={title}
        onChange={setTitle}
        maxLength={RULE_TITLE_MAX}
        placeholder="e.g. Kneel when I come home"
      />
      <Field
        label="Details (optional)"
        value={body}
        onChange={setBody}
        multiline
        maxLength={RULE_BODY_MAX}
        placeholder="When it applies, exactly how, and what happens if she forgets…"
      />
      <Choice label="Category" choices={RULE_CATEGORIES} value={category} onChange={setCategory} />
      <Hint>
        Rules never override safewords or limits. She can always say no, slow down or stop.
      </Hint>
      {row ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action label="Cancel" secondary disabled={busy} onPress={onCancel} />
          </View>
          <View className="flex-1">
            <Action
              label={busy ? "Saving…" : "Save changes"}
              disabled={busy}
              onPress={() => submit(row.data.status)}
            />
          </View>
        </View>
      ) : (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action
              label="Save as draft"
              secondary
              disabled={busy}
              onPress={() => submit("draft")}
            />
          </View>
          <View className="flex-1">
            <Action
              label={busy ? "Saving…" : "Make it law"}
              disabled={busy}
              onPress={() => submit("active")}
            />
          </View>
        </View>
      )}
    </>
  );
}

/** Compact row that opens a tuning sheet. */
function TuneRow({
  icon,
  title,
  summary,
  onPress,
}: {
  icon: IconName;
  title: string;
  summary: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title + ". " + summary}
      onPress={onPress}
      className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
        <LucideIcon name={icon} className="h-5 w-5 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h5">{title}</Text>
        <Text className="text-caption leading-5 text-muted-foreground" numberOfLines={1}>
          {summary}
        </Text>
      </View>
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}

/** "Label — value" line for read-only settings. */
function ReadLine({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3 border-b border-border py-2">
      <Text className="flex-1 text-body text-muted-foreground">{label}</Text>
      <Text quote={"House rules › " + label} className="text-h6">
        {value}
      </Text>
    </View>
  );
}

function SaveRow({
  busy,
  onCancel,
  onSave,
}: {
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <View className="flex-row gap-2 pt-1">
      <View className="flex-1">
        <Action label="Cancel" secondary disabled={busy} onPress={onCancel} />
      </View>
      <View className="flex-1">
        <Action label={busy ? "Saving…" : "Save"} disabled={busy} onPress={onSave} />
      </View>
    </View>
  );
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

function EconomyEditor({
  house,
  canEdit,
  busy,
  onSave,
  onCancel,
}: {
  house: HouseSettings;
  canEdit: boolean;
  busy: boolean;
  onSave: (e: HouseSettings["economy"]) => void;
  onCancel: () => void;
}) {
  const e = house.economy;
  const [base, setBase] = useState(String(e.basePoints));
  const [bonus, setBonus] = useState(String(e.bonusPoints));
  const [mult, setMult] = useState<Record<Difficulty, string>>({
    easy: fmt(e.multipliers.easy),
    standard: fmt(e.multipliers.standard),
    hard: fmt(e.multipliers.hard),
    intense: fmt(e.multipliers.intense),
  });
  const [error, setError] = useState("");
  if (!canEdit)
    return (
      <>
        <Hint>How many points a task is worth before he sets it, and his one-tap bonus.</Hint>
        <ReadLine label="Base points per task" value={String(e.basePoints)} />
        {DIFFICULTIES.map((d) => (
          <ReadLine
            key={d.key}
            label={d.label + " (×" + fmt(e.multipliers[d.key]) + ")"}
            value={plural(suggestedPoints(house, d.key), "point")}
          />
        ))}
        <ReadLine label="One-tap bonus" value={plural(e.bonusPoints, "point")} />
      </>
    );
  function save() {
    setError("");
    try {
      const multipliers = { ...e.multipliers };
      for (const d of DIFFICULTIES)
        multipliers[d.key] = readNumber(mult[d.key], d.label + " multiplier", 0.1, 20, false);
      onSave({
        basePoints: readNumber(base, "Base points", 1, 10000),
        bonusPoints: readNumber(bonus, "Bonus", 1, 10000),
        multipliers,
      });
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    }
  }
  return (
    <>
      <Hint>
        New Good Girl tasks start at base points × the difficulty multiplier. You can still change
        any task’s points when you set it.
      </Hint>
      <Field
        label="Base points per task"
        value={base}
        onChange={setBase}
        keyboard="numeric"
        maxLength={5}
      />
      <View className="flex-row flex-wrap gap-2">
        {DIFFICULTIES.map((d) => (
          <View key={d.key} className="w-[48%] grow">
            <Field
              label={d.label + " ×"}
              value={mult[d.key]}
              onChange={(v) => setMult((m) => ({ ...m, [d.key]: v }))}
              keyboard="numeric"
              maxLength={5}
            />
          </View>
        ))}
      </View>
      <Field
        label="One-tap bonus (points)"
        value={bonus}
        onChange={setBonus}
        keyboard="numeric"
        maxLength={5}
      />
      <ErrorBox message={error} />
      <SaveRow busy={busy} onCancel={onCancel} onSave={save} />
    </>
  );
}

/** Editable list of short strings shown as removable chips. */
function StringList({
  label,
  items,
  onChange,
  placeholder,
  max = 30,
  itemMax = 40,
}: {
  label: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max?: number;
  itemMax?: number;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  function add() {
    const x = draft.replace(/\s+/g, " ").trim();
    setError("");
    if (!x) return;
    if (items.some((y) => y.toLowerCase() === x.toLowerCase()))
      return setError("“" + x + "” is already there.");
    if (items.length >= max) return setError("That’s plenty. Remove one first.");
    onChange([...items, x]);
    setDraft("");
  }
  return (
    <View className="gap-2">
      <Text className="text-h6">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((x) => (
          <View
            key={x}
            className="flex-row items-center gap-1 rounded-full border border-primary/40 bg-secondary px-3 py-1.5"
          >
            <Text className="text-body text-secondary-foreground">{x}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Remove " + x}
              hitSlop={10}
              onPress={() => onChange(items.filter((y) => y !== x))}
            >
              <LucideIcon name="X" className="h-3.5 w-3.5 text-secondary-foreground" />
            </Pressable>
          </View>
        ))}
      </View>
      <View className="flex-row items-end gap-2">
        <View className="flex-1">
          <Field
            label={"Add to " + label.toLowerCase()}
            value={draft}
            onChange={setDraft}
            maxLength={itemMax}
            placeholder={placeholder}
          />
        </View>
        <Action label="Add" secondary onPress={add} />
      </View>
      <ErrorBox message={error} />
    </View>
  );
}

type TierDraft = { key: string; label: string; deduction: string };

function PenanceEditor({
  house,
  canEdit,
  busy,
  onSave,
  onCancel,
}: {
  house: HouseSettings;
  canEdit: boolean;
  busy: boolean;
  onSave: (p: HouseSettings["penance"]) => void;
  onCancel: () => void;
}) {
  const p = house.penance;
  const [categories, setCategories] = useState(p.categories);
  const [restitution, setRestitution] = useState(p.restitution);
  const [tiers, setTiers] = useState<TierDraft[]>(
    p.tiers.map((t) => ({ key: t.key, label: t.label, deduction: String(t.deduction) })),
  );
  const [error, setError] = useState("");
  if (!canEdit)
    return (
      <>
        <Hint>How penance is weighed. Deductions come off the points balance.</Hint>
        <Eyebrow>Tiers</Eyebrow>
        {p.tiers.map((t) => (
          <ReadLine key={t.key} label={t.label} value={"−" + plural(t.deduction, "point")} />
        ))}
        <Eyebrow>Categories</Eyebrow>
        <Text quote="House rules › Penance categories" className="text-body leading-6">
          {p.categories.join(" · ") || "None yet"}
        </Text>
        <Eyebrow>Ways to make it right</Eyebrow>
        <Text quote="House rules › Restitution" className="text-body leading-6">
          {p.restitution.join(" · ") || "None yet"}
        </Text>
      </>
    );
  function save() {
    setError("");
    try {
      if (!tiers.length) throw new Error("Keep at least one tier.");
      const out: PenanceTier[] = tiers.map((t) => {
        const label = t.label.replace(/\s+/g, " ").trim();
        if (!label) throw new Error("Every tier needs a name.");
        if (label.length > 40) throw new Error("Keep tier names under 40 characters.");
        return { key: t.key, label, deduction: readNumber(t.deduction, label + " deduction", 0, 10000) };
      });
      onSave({ categories, tiers: out, restitution });
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    }
  }
  return (
    <>
      <Hint>
        Tiers set how many points a penance takes off her balance. Every deduction is written to the
        Points Ledger, so you can both see exactly why the balance moved.
      </Hint>
      <View className="gap-2">
        <Text className="text-h6">Tiers</Text>
        {tiers.map((t, i) => (
          <View key={t.key} className="flex-row items-end gap-2">
            <View className="flex-1">
              <Field
                label={"Tier " + (i + 1)}
                value={t.label}
                onChange={(v) => setTiers((all) => all.map((x, j) => (j === i ? { ...x, label: v } : x)))}
                maxLength={40}
              />
            </View>
            <View className="w-24">
              <Field
                label="− points"
                value={t.deduction}
                onChange={(v) =>
                  setTiers((all) => all.map((x, j) => (j === i ? { ...x, deduction: v } : x)))
                }
                keyboard="numeric"
                maxLength={5}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Remove tier " + (t.label || i + 1)}
              hitSlop={6}
              onPress={() => setTiers((all) => all.filter((_, j) => j !== i))}
              className="mb-1.5 h-9 w-9 items-center justify-center rounded-full border border-border bg-card"
            >
              <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
            </Pressable>
          </View>
        ))}
        {tiers.length < 8 && (
          <View className="flex-row">
            <SmallButton
              icon="Plus"
              label="Add a tier"
              onPress={() =>
                setTiers((all) => [
                  ...all,
                  { key: "t" + randomUUID().slice(0, 8), label: "", deduction: "10" },
                ])
              }
            />
          </View>
        )}
      </View>
      <StringList
        label="Categories"
        items={categories}
        onChange={setCategories}
        placeholder="e.g. Sass"
      />
      <StringList
        label="Ways to make it right"
        items={restitution}
        onChange={setRestitution}
        placeholder="e.g. Breakfast in bed"
        itemMax={60}
      />
      <ErrorBox message={error} />
      <SaveRow busy={busy} onCancel={onCancel} onSave={save} />
    </>
  );
}

type Tuning = "economy" | "penance";

/** House rules (Husband writes, Wife reads active ones) plus his economy and tuning dials. */
export function HouseScreen() {
  const bm = useBM();
  const { rules, canEdit, save } = useHouseRules();
  const house = useHouse();
  const a = useAction();
  const [filter, setFilter] = useState<RuleStatus>("active");
  const [editing, setEditing] = useState<{ row: RuleRow | null } | null>(null);
  const [tuning, setTuning] = useState<Tuning | null>(null);
  const her = wifeTitle(bm.relationship);
  const him = husbandTitle(bm.relationship);
  const h = house.house;
  const visible = rules.filter((r) => r.data.status === (canEdit ? filter : "active"));
  const count = (s: RuleStatus) => rules.filter((r) => r.data.status === s).length;
  const setStatus = (row: RuleRow, status: RuleStatus) =>
    void a.run(async () => {
      await save(row.note.id, { ...row.data, status });
      a.setMessage(
        status === "active"
          ? "It’s law now. Your " + her + " can see it."
          : status === "archived"
            ? "Archived. It’s off her list but kept for the record."
            : "Back in your drafts — she can’t see it.",
      );
    });
  const tuneSave = (change: (x: HouseSettings) => HouseSettings) =>
    void a.run(async () => {
      await house.save(change);
      setTuning(null);
      a.setMessage("Saved. The new settings apply from now on.");
    });
  const tuneTitle =
    tuning === "economy" ? "Economy" : "Penance calibration";
  return (
    <Page>
      <Heading
        eyebrow={canEdit ? "Your house, your rules" : him + "’s house"}
        title="House rules"
        subtitle={
          canEdit
            ? "Standing rules for your " + her + ", plus the dials for points, penance and her pet."
            : "What " + him + " expects, every day. Long-press any rule to ask him about it."
        }
      />
      <Section
        title="The rules"
        action={
          canEdit ? { label: "New rule", onPress: () => setEditing({ row: null }) } : undefined
        }
      >
        {canEdit && (
          <Choice
            row
            label="Show"
            choices={RULE_STATUS.map((s) => s.key)}
            display={(k) => {
              const s = RULE_STATUS.find((x) => x.key === k);
              const n = count(k as RuleStatus);
              return (s?.label ?? k) + (n ? " · " + n : "");
            }}
            value={filter}
            onChange={(v) => setFilter(v as RuleStatus)}
          />
        )}
        {!!a.message && <Hint>{a.message}</Hint>}
        <ErrorBox message={a.error} />
        {visible.length ? (
          visible.map((row) => (
            <RuleCard
              key={row.note.id}
              row={row}
              canEdit={canEdit}
              busy={a.busy}
              onEdit={() => setEditing({ row })}
              onStatus={(s) => setStatus(row, s)}
            />
          ))
        ) : (
          <Card>
            <Text className="text-h5">
              {canEdit
                ? filter === "active"
                  ? "No rules in force yet"
                  : filter === "draft"
                    ? "No drafts"
                    : "Nothing archived"
                : "No house rules yet"}
            </Text>
            <Hint>
              {canEdit
                ? filter === "active"
                  ? "Posture, attire, morning greetings, bedtime check-ins — lay down the law."
                  : "Drafts stay private until you make them law."
                : him + " hasn’t laid down the law — yet. Enjoy it while it lasts."}
            </Hint>
            {canEdit && filter !== "archived" && (
              <View className="flex-row">
                <SmallButton
                  icon="Plus"
                  label="Write a rule"
                  onPress={() => setEditing({ row: null })}
                />
              </View>
            )}
          </Card>
        )}
      </Section>
      <Section title="Economy & tuning">
        <MenuGroup>
          <TuneRow
            icon="Coins"
            title="Economy"
            summary={
              "Base " +
              plural(h.economy.basePoints, "point") +
              " · bonus " +
              plural(h.economy.bonusPoints, "point")
            }
            onPress={() => setTuning("economy")}
          />
          <TuneRow
            icon="Scale"
            title="Penance calibration"
            summary={
              plural(h.penance.tiers.length, "tier") +
              " · " +
              plural(h.penance.categories.length, "category", "categories") +
              " · " +
              plural(h.penance.restitution.length, "way", "ways") +
              " to make it right"
            }
            onPress={() => setTuning("penance")}
          />
          {/* Her pet is tuned in his Developer box (contract B12). */}
        </MenuGroup>
        <View className="flex-row items-center gap-3 rounded-2xl border border-tertiary/30 bg-card px-4 py-3">
          <LucideIcon name="BookOpenText" className="h-5 w-5 text-tertiary" />
          <Text className="flex-1 text-caption leading-5 text-muted-foreground">
            Bonuses and penance deductions are recorded in System log → Points, each with its
            reason.
          </Text>
          <SmallButton
            icon="ChevronRight"
            label="System log"
            onPress={() => router.push(to(R.systemLog, { category: "points" }))}
          />
        </View>
        {!canEdit && (
          <Hint>{"Only " + him + " can change these. You can always see how they’re set."}</Hint>
        )}
      </Section>
      <Sheet
        open={!!editing}
        onClose={() => !a.busy && setEditing(null)}
        title={editing?.row ? "Edit rule" : "New house rule"}
        eyebrow={editing?.row ? STATUS_LABEL[editing.row.data.status] : "Draft or law — your call"}
        maxHeight={0.9}
      >
        {!!editing && (
          <>
            <RuleForm
              key={editing.row?.note.id ?? "new"}
              row={editing.row}
              busy={a.busy}
              onCancel={() => setEditing(null)}
              onSave={(r) =>
                void a.run(async () => {
                  await save(editing.row?.note.id ?? null, r);
                  setEditing(null);
                  if (!editing.row) setFilter(r.status);
                  a.setMessage(
                    r.status === "active"
                      ? "It’s law now. Your " + her + " can see it."
                      : "Saved. Only you can see it until you make it law.",
                  );
                })
              }
            />
            <ErrorBox message={a.error} />
          </>
        )}
      </Sheet>
      <Sheet
        open={!!tuning}
        onClose={() => !a.busy && setTuning(null)}
        title={tuneTitle}
        eyebrow={canEdit ? "Your dials" : "Set by " + him}
        maxHeight={0.9}
      >
        {tuning === "economy" && (
          <EconomyEditor
            house={h}
            canEdit={canEdit}
            busy={a.busy}
            onCancel={() => setTuning(null)}
            onSave={(economy) => tuneSave((x) => ({ ...x, economy }))}
          />
        )}
        {tuning === "penance" && (
          <PenanceEditor
            house={h}
            canEdit={canEdit}
            busy={a.busy}
            onCancel={() => setTuning(null)}
            onSave={(penance) => tuneSave((x) => ({ ...x, penance }))}
          />
        )}
        <ErrorBox message={a.error} />
      </Sheet>
    </Page>
  );
}
