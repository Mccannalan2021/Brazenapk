import {WidgetDeck} from "./lair-widgets";
import React from "react";
import { Linking, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Card, Eyebrow, Figure, Hint, MenuGroup, Meta, NavigationRow, Section, Text, formatWhen } from "./ui";
import { ObedienceCard } from "./system-log";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { isOpenClaim } from "~/lib/bm/reward-claims";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R, to } from "~/lib/bm/routes";
import { logBreak } from "~/lib/bm/take-break";
import { HOST_NAME } from "~/lib/bm/host";
import type { Tables } from "~/lib/bm-database";
import { FreeUseCard } from "./free-use";
import { useDesire } from "~/lib/bm/desire";
import { useFamilyPlanning } from "~/lib/bm/features";

/** His most recent shared check-in (bm_check_ins), for the Us screens (contract B6 6.3/6.5). */
export function useLatestCheckIn(role: "husband" | "wife") {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const who = bm.relationship?.members.find((m) => m.role === role)?.user_id ?? "";
  const poll = usePoll(30000);
  return useQuery({
    queryKey: dataKey(uid, rid, "latestCheckIn:" + role),
    enabled: !!uid && !!rid && !!who,
    refetchInterval: poll,
    queryFn: async () =>
      ((assertResult(
        await supabase
          .from("bm_check_ins")
          .select("*")
          .eq("relationship_id", rid)
          .eq("author_id", who)
          .order("shared_at", { ascending: false })
          .limit(1),
      ) ?? [])[0] as Tables<"bm_check_ins"> | undefined) ?? null,
  });
}

/** One check-in, compact. */
function CheckInLine({ c, name }: { c: Tables<"bm_check_ins"> | null | undefined; name: string }) {
  if (!c) return <Hint>{name === "You" ? "You haven’t checked in yet." : name + " hasn’t checked in yet."}</Hint>;
  return (
    <View className="gap-1">
      <Text className="text-h5">{c.mood || "Checked in"}</Text>
      {!!c.wants && <Text className="text-body leading-6 text-muted-foreground">{c.wants}</Text>}
      <View className="flex-row flex-wrap gap-2">
        {c.horniness !== null && <Meta icon="Flame" text={"Horniness " + c.horniness + "/10"} />}
        {c.happiness !== null && <Meta icon="Smile" text={"Happiness " + c.happiness + "%"} />}
        <Meta icon="Clock" text={formatWhen(c.shared_at)} />
      </View>
    </View>
  );
}


/** Together → the new homes: date night, chat with a stranger, system log, photos, family planning, Scott's advice. */
export function TogetherLinks() {
  const fp = useFamilyPlanning();
  const invalidate = useInvalidate();
  return (
    <MenuGroup>
      <NavigationRow
        icon="Dices"
        title="Date night"
        subtitle="Spin a night from what you both love, or send a Spontaneous scene"
        onPress={() => router.push(R.dateNight)}
      />
      <NavigationRow
        icon="Gamepad2"
        title="Brazen Malice game"
        subtitle="Open the game and play together"
        onPress={() => void Linking.openURL("https://1b13a5380b.draftbit.dev")}
      />
      <NavigationRow
        icon="VenetianMask"
        title="Chat with a stranger"
        subtitle="Pick a nickname and flirt like you’ve never met"
        onPress={() => router.push(R.strangerChat)}
      />
      <NavigationRow
        icon="ScrollText"
        title="System log"
        subtitle="Every order, verdict, point and token"
        onPress={() => router.push(R.systemLog)}
      />
      <NavigationRow
        icon="Images"
        title="Media"
        subtitle="Body parts and your shared photo albums"
        onPress={() => router.push(R.media)}
      />
      {/* Always opens; before you've both said yes in Get Pregnant it warns first (app/family-planning.tsx). */}
      <NavigationRow
        icon="CalendarHeart"
        title="Family planning"
        subtitle={
          fp.open
            ? "Her cycle, contraception, pregnancy and baby names"
            : "Not both said yes in Get Pregnant yet — you can still look"
        }
        onPress={() => router.push(R.familyPlanning)}
      />
      {/* Notes the break in the Diary (whoever taps), then opens Notify partner's Send on "space". */}
      <NavigationRow
        icon="Coffee"
        title="Take a break"
        subtitle="Ask for a breather — it’s noted in the Diary"
        onPress={() => {
          void logBreak()
            .then((logged) => (logged ? invalidate("activity") : undefined))
            .catch(() => undefined);
          router.push(to(R.alerts, { compose: "1", event: "space" }));
        }}
      />
      <NavigationRow
        icon="MessagesSquare"
        title={HOST_NAME + "’s relationship advice"}
        subtitle="Ask about the two of you"
        onPress={() => router.push(R.advice)}
      />
    </MenuGroup>
  );
}

/**
 * The Husband screen (contract B6 6.5): the same skeleton as hers, his content — his latest
 * check-in, his economy at a glance (view-only), and quick links. Editing lives on Tasks.
 */
export function HusbandGlance() {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const d = useData("balances", "tasks", "rewards");
  const latest = useLatestCheckIn("husband");
  const desire = useDesire();
  const awaiting = d.occurrences.filter(
    (o) => o.assigned_to === husbandId && o.review_status === "pending",
  ).length;
  const hisRewards = new Set(d.rewards.filter((r) => r.assigned_to === husbandId).map((r) => r.id));
  const pending = d.claims.filter((c) => isOpenClaim(c) && hisRewards.has(c.reward_id)).length;
  return (
    <>
      <WidgetDeck id="husband-glance" title="Overview" widgets={[
      {id:"check-in",title:"Latest check-in",content:<Card>
        <Eyebrow>{husband ? "Your latest check-in" : his + "’s latest check-in"}</Eyebrow>
        <CheckInLine c={latest.data} name={husband ? "You" : his} />
      </Card>},
      {id:"points",title:"Points",content:<Card glow>
        <Eyebrow>{husband ? "Your points" : his + "’s points"}</Eyebrow>
        {d.ready ? (
          <>
            <Figure value={d.balances?.husband?.points ?? 0} size={36} className="text-secondary-foreground" />
            <View className="flex-row flex-wrap gap-2">
              <Meta
                icon="Hourglass"
                text={awaiting + (husband ? " of your tasks awaiting " : " of his tasks awaiting ") + her}
              />
              <Meta
                icon="Gift"
                tone="gold"
                text={pending + (husband ? " of your rewards pending" : " of his rewards pending")}
              />
            </View>
          </>
        ) : (
          <Hint>Counting…</Hint>
        )}
      </Card>},
      {id:"summary",title:"Progress history",content:husband?<ObedienceCard/>:null}
      ]}/>
      {/* Her free use, read-only here (README decision 5); her switch lives on her Lair. */}
      <FreeUseCard desire={desire} readOnly />
      <Section title="Quick links">
        <MenuGroup>
          <NavigationRow
            icon="ScanHeart"
            title={husband ? "My body lists" : his + "’s body lists"}
            subtitle="Under Media"
            onPress={() => router.push(husband ? R.body : R.partnerBody)}
          />
          {husband && (
            <NavigationRow
              icon="SlidersHorizontal"
              title="Preferences & settings"
              onPress={() => router.push(R.preferences)}
            />
          )}
          <NavigationRow
            icon="Gem"
            title="His rewards"
            subtitle="Set and claimed on the Tasks page"
            onPress={() => router.push(R.favours)}
          />
        </MenuGroup>
      </Section>
    </>
  );
}
