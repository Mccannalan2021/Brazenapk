import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Action,
  Choice,
  ErrorBox,
  Field,
  Hint,
  MenuGroup,
  Section,
  Skeleton,
  Text,
  useAction,
} from "./ui";
import { SwitchRow } from "./settings";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { useData, useInvalidate } from "~/lib/bm/data";
import { wifeTitle } from "~/lib/bm/titles";
import { pickJsonFile, saveJsonFile } from "~/lib/bm/json-file";
import type { Json } from "~/lib/bm-database";

/** Is the Developer box on for me? (bm_developer_flags, contract B12.) */
/**
 * Our own export's plain day list says `period` (a flow or a start/end mark) and
 * `basal_temperature`; the importer reads `flow` / `period_mark` and `temperature`.
 */
function importable(day: unknown) {
  if (!day || typeof day !== "object" || Array.isArray(day)) return day;
  const d = { ...(day as Record<string, unknown>) };
  const period = typeof d.period === "string" ? d.period.toLowerCase() : "";
  if (period && d.flow === undefined && d.period_mark === undefined) {
    if (["started", "ended", "none"].includes(period)) d.period_mark = period;
    else d.flow = period;
  }
  if (d.temperature === undefined && typeof d.basal_temperature === "number")
    d.temperature = d.basal_temperature;
  return d;
}

export function useDeveloper() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const husband = bm.relationship?.role === "husband";
  const q = useQuery({
    queryKey: dataKey(uid, rid, "developer"),
    enabled: !!uid && !!rid && husband,
    queryFn: async () => {
      const rows = assertResult(
        await supabase.from("bm_developer_flags").select("enabled").eq("user_id", uid),
      ) as { enabled: boolean }[] | null;
      return !!rows?.[0]?.enabled;
    },
  });
  return { on: !!q.data, ready: !husband || q.data !== undefined };
}

/**
 * His Developer box (Preferences, husband only; she has none). The server checks the flag for
 * every tool behind it: diagnostics, export / import and pet logic (contracts B12, B6).
 */
export function DeveloperSection() {
  const bm = useBM();
  const qc = useQueryClient();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const dev = useDeveloper();
  const a = useAction();
  if (bm.relationship?.role !== "husband") return null;
  return (
    <Section title="Developer">
      <MenuGroup>
        <SwitchRow
          icon="Wrench"
          title="Developer box"
          subtitle={
            dev.on
              ? "On. Every change you make here is written to the system log."
              : "Tools for tuning the app. Off unless you need them."
          }
          value={dev.on}
          disabled={!dev.ready || a.busy}
          onChange={() =>
            void a.run(async () => {
              assertResult(await supabase.rpc("bm_set_developer", { enabled: !dev.on }));
              await qc.invalidateQueries({ queryKey: dataKey(uid, rid, "developer") });
            })
          }
        />
      </MenuGroup>
      <ErrorBox message={a.error} />
      {dev.on && <DevTools />}
      {dev.on && <PetLogic />}
    </Section>
  );
}

type Draft = {
  full_hours: string;
  xp_curve: string;
  hunger_alert: string;
  food_value: string;
  missed_reminder_drain: string;
  dies_after_hours: string;
  zero_state: string;
  rescue_rule: string;
};
const NUMBERS: { key: keyof Draft; label: string }[] = [
  { key: "full_hours", label: "Hours from full to empty · 6–720" },
  { key: "xp_curve", label: "XP curve · higher means slower levels" },
  { key: "hunger_alert", label: "Hunger alert at (%)" },
  { key: "food_value", label: "A pet-care treat refills (%)" },
  { key: "missed_reminder_drain", label: "Drain per day with a missed locked reminder (%) · 0 is off" },
];
const ZERO_LABEL: Record<string, string> = { starving: "Starving", sulking: "Sulking", dead: "Dies" };
const RESCUE_LABEL: Record<string, string> = {
  any_meal: "Any meal or treat",
  full_meal: "Only a Good Girl task",
};

/** Pet logic (bm_pet_settings_save): how fast her pet drains, levels and what empty means. */
function PetLogic() {
  const her = wifeTitle(useBM().relationship);
  const d = useData("pet");
  const invalidate = useInvalidate();
  const a = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const settings = d.pet?.settings;
  useEffect(() => {
    if (!settings || draft) return;
    const v = (k: string, dflt: string) => String(settings[k] ?? dflt);
    setDraft({
      full_hours: v("full_hours", "96"),
      xp_curve: v("xp_curve", "25"),
      hunger_alert: v("hunger_alert", "30"),
      food_value: v("food_value", "100"),
      missed_reminder_drain: v("missed_reminder_drain", "0"),
      dies_after_hours: v("dies_after_hours", "72"),
      zero_state: v("zero_state", "starving"),
      rescue_rule: v("rescue_rule", "any_meal"),
    });
  }, [settings, draft]);
  if (!d.ready || !draft) return <Skeleton rows={1} />;
  // Always from the latest draft, so quick typing right after the box opens never drops a change.
  const set = (k: keyof Draft, v: string) => setDraft((cur) => (cur ? { ...cur, [k]: v } : cur));
  const num = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 6);
  return (
    <View className="gap-4 rounded-2xl border border-border bg-card p-4">
      <View className="gap-1">
        <Text className="text-h5">Pet logic</Text>
        <Hint>{"How " + her + "’s pet lives. The defaults are how it has always behaved."}</Hint>
      </View>
      {NUMBERS.map((n) => (
        <Field
          key={n.key}
          label={n.label}
          value={draft[n.key]}
          onChange={(v) => set(n.key, num(v))}
          keyboard="numeric"
          maxLength={6}
        />
      ))}
      <Choice
        label="When it runs empty"
        choices={["starving", "sulking", "dead"]}
        value={draft.zero_state}
        onChange={(v) => set("zero_state", v)}
        display={(v) => ZERO_LABEL[v] ?? v}
      />
      {draft.zero_state === "dead" && (
        <Field
          label="Hours empty before it dies · 1–2160"
          value={draft.dies_after_hours}
          onChange={(v) => set("dies_after_hours", num(v))}
          keyboard="numeric"
          maxLength={6}
        />
      )}
      <Choice
        label="What brings it back"
        choices={["any_meal", "full_meal"]}
        value={draft.rescue_rule}
        onChange={(v) => set("rescue_rule", v)}
        display={(v) => RESCUE_LABEL[v] ?? v}
      />
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
      <Action
        label={a.busy ? "Saving…" : "Save pet logic"}
        icon="Check"
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            const changes: Record<string, number | string> = {
              zero_state: draft.zero_state,
              rescue_rule: draft.rescue_rule,
            };
            for (const k of [...NUMBERS.map((n) => n.key), "dies_after_hours" as const]) {
              const value = Number(draft[k]);
              if (draft[k] === "" || !Number.isFinite(value))
                throw new Error("Fill in every number first.");
              changes[k] = value;
            }
            assertResult(await supabase.rpc("bm_pet_settings_save", { changes }));
            await invalidate("pet");
            a.setMessage("Saved. Her pet follows the new rules from now on.");
          })
        }
      />
    </View>
  );
}

const EXPORTS = [
  { key: "family_planning", label: "Family planning" },
  { key: "diary", label: "Diary" },
  { key: "points", label: "Points" },
  { key: "pet", label: "Pet" },
  { key: "tasks_history", label: "Tasks history" },
  { key: "system_log", label: "System log" },
  { key: "profiles", label: "Profiles" },
];
type Preview = {
  batch_id: string;
  days: number;
  new_days: number;
  skipped: number;
  from: string | null;
  to: string | null;
  conflicts: { date: string }[];
};

/** Diagnostics and export / import (contract B6 6.8–6.10). */
function DevTools() {
  const a = useAction();
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [pick, setPick] = useState<string[]>(["family_planning"]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [overwrite, setOverwrite] = useState<string[]>([]);
  const [applied, setApplied] = useState<string | null>(null);
  const rpc = async (name: string, args?: Record<string, unknown>) => {
    const r = await supabase.rpc(name as "bm_dev_inspect", args as never);
    if (r.error) throw new Error(r.error.message);
    return r.data as unknown;
  };
  const row = (label: string, value: string) => (
    <View key={label} className="flex-row justify-between gap-3">
      <Text className="text-caption text-muted-foreground">{label}</Text>
      <Text className="flex-shrink text-right text-caption">{value}</Text>
    </View>
  );
  const engine = report?.engine as { engine_version?: number } | undefined;
  const toggle = (list: string[], x: string) =>
    list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
  return (
    <View className="gap-4 rounded-2xl border border-border bg-card p-4">
      <Text className="text-h5">Diagnostics</Text>
      <View className="flex-row flex-wrap gap-2">
        <Action
          secondary
          icon="Stethoscope"
          label={a.busy ? "Looking…" : "Inspect our data"}
          disabled={a.busy}
          onPress={() =>
            void a.run(async () =>
              setReport((await rpc("bm_dev_inspect")) as Record<string, unknown>),
            )
          }
        />
      </View>
      {!!report && (
        <View className="gap-1.5">
          {row("Engine", String(engine?.engine_version ?? "?"))}
          {row("Waiting on someone", String(report.needs_approval ?? 0))}
          {row("Safeword pause", report.paused ? "On" : "Off")}
          {row("Unreadable records", String((report.unparsed as unknown[] | undefined)?.length ?? 0))}
          {row("Snapshots kept", String((report.snapshots as unknown[] | undefined)?.length ?? 0))}
          {Object.entries((report.rows as Record<string, number>) ?? {}).map(([t, n]) =>
            row(t.replace(/^bm_/, "").replace(/_/g, " "), String(n)),
          )}
        </View>
      )}
      <Text className="text-h5">Export</Text>
      <View className="flex-row flex-wrap gap-2">
        {EXPORTS.map((e) => (
          <Chip
            key={e.key}
            label={e.label}
            on={pick.includes(e.key)}
            onPress={() => setPick(toggle(pick, e.key))}
          />
        ))}
      </View>
      <Hint>
        A plain JSON file of exactly what you choose. It’s our own format, not Flo’s — Flo doesn’t
        publish theirs.
      </Hint>
      <Action
        icon="Download"
        label="Export"
        disabled={a.busy || !pick.length}
        onPress={() =>
          void a.run(async () => {
            const data = await rpc("bm_export", { categories: pick });
            await saveJsonFile(
              "scott-ai-export-" + new Date().toISOString().slice(0, 10) + ".json",
              JSON.stringify(data, null, 2),
            );
            a.setMessage("Exported.");
          })
        }
      />
      <Text className="text-h5">Import cycle days</Text>
      <Hint>
        From a file in our export format (a list of days with date, flow, symptoms…). Flo import
        is coming once we’ve seen your Flo file.
      </Hint>
      <Action
        secondary
        icon="Upload"
        label="Choose a file"
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            setApplied(null);
            const text = await pickJsonFile();
            if (!text) return;
            let parsed: unknown;
            try {
              parsed = JSON.parse(text);
            } catch {
              throw new Error("That file isn’t JSON.");
            }
            const x = parsed as {
              days?: unknown;
              family_planning?: { cycle_days_simple?: unknown };
            };
            const days = Array.isArray(parsed)
              ? parsed
              : (x.days ?? x.family_planning?.cycle_days_simple);
            if (!Array.isArray(days)) throw new Error("No list of days in that file.");
            const p = (await rpc("bm_import_preview", {
              payload: { source: "file", days: days.map(importable) } as unknown as Json,
            })) as Preview;
            setPreview(p);
            setOverwrite([]);
          })
        }
      />
      {!!preview && (
        <View className="gap-2 rounded-2xl bg-muted p-3">
          <Text className="text-h6">
            {preview.days + " days" + (preview.from ? " · " + preview.from + " → " + preview.to : "")}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {preview.new_days +
              " new · " +
              preview.conflicts.length +
              " already logged · " +
              preview.skipped +
              " skipped"}
          </Text>
          {preview.conflicts.length > 0 && (
            <>
              <Hint>Tap the days you want the file to replace. The rest stay as logged.</Hint>
              <View className="flex-row flex-wrap gap-2">
                {preview.conflicts.map((c) => (
                  <Chip
                    key={c.date}
                    label={c.date}
                    on={overwrite.includes(c.date)}
                    onPress={() => setOverwrite(toggle(overwrite, c.date))}
                  />
                ))}
              </View>
            </>
          )}
          <Action
            icon="Check"
            label="Import"
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                const r = (await rpc("bm_import_apply", {
                  batch_id: preview.batch_id,
                  overwrite,
                })) as { added?: number; replaced?: number };
                setApplied(preview.batch_id);
                setPreview(null);
                a.setMessage(
                  "Imported: " +
                    (r.added ?? 0) +
                    " added, " +
                    (r.replaced ?? 0) +
                    " replaced. A snapshot was taken first.",
                );
              })
            }
          />
        </View>
      )}
      {!!applied && (
        <Action
          secondary
          icon="Undo2"
          label="Undo that import"
          disabled={a.busy}
          onPress={() =>
            void a.run(async () => {
              await rpc("bm_import_undo", { batch_id: applied });
              setApplied(null);
              a.setMessage("Undone — the days are back as they were.");
            })
          }
        />
      )}
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={
        "h-9 justify-center rounded-full border px-3 " +
        (on ? "border-primary bg-primary" : "border-border bg-card")
      }
    >
      <Text className={"text-caption " + (on ? "text-primary-foreground" : "text-foreground")}>
        {label}
      </Text>
    </Pressable>
  );
}
