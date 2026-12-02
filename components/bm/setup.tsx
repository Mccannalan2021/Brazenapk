import React, { useState } from "react";
import { Share, View } from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Action, Card, ErrorBox, Field, Heading, Hint, Page, Text, useAction } from "./ui";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { wifeTitle } from "~/lib/bm/titles";
import { entranceHint } from "~/lib/bm/entrance";
import { R } from "~/lib/bm/routes";
export function PartnerCode() {
  const {
    inviteCode: code,
    setInviteCode: setCode,
    inviteExpiresAt: expiry,
    setInviteExpiresAt: setExpiry,
    relationship,
    refresh,
  } = useBM();
  const a = useAction();
  if (relationship?.role !== "husband" || relationship.partner_joined) return null;
  return (
    <Card>
      <Text className="text-h3">{"Summon your " + wifeTitle(relationship)}</Text>
      <Hint>
        She creates her own account, then enters this code to come to you. It works once, expires in
        7 days, and making a new one cancels the old.
      </Hint>
      {code ? (
        <>
          <View className="rounded-2xl border border-primary/40 bg-secondary p-4 gap-2">
            <Text className="text-caption tracking-[3px] text-tertiary">FOR HER EYES ONLY</Text>
            <Text
              selectable
              accessibilityLabel="Husband partner code"
              className="text-h5 tracking-widest text-secondary-foreground"
            >
              {code.match(/.{1,8}/g)?.join(" ")}
            </Text>
          </View>
          {!!expiry && <Hint>Expires {new Date(expiry).toLocaleDateString()}</Hint>}
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Action
                label="Copy code"
                secondary
                onPress={() =>
                  void a.run(async () => {
                    if (!(await Clipboard.setStringAsync(code)))
                      throw new Error("Copy was unavailable. Select the code to copy it.");
                    a.setMessage("Copied. Now slip it to her — quietly.");
                  })
                }
              />
            </View>
            <View className="flex-1">
              <Action
                label="Share code"
                secondary
                onPress={() =>
                  void a.run(async () => {
                    await Share.share({
                      message:
                        "I’ve made us a secret place. Create your account on Scott.AI and enter this code to come to me: " +
                        code,
                    });
                  })
                }
              />
            </View>
          </View>
        </>
      ) : (
        <Hint>
          Make a fresh code to invite her in. For privacy, codes vanish from this device after a
          reload.
        </Hint>
      )}
      <Action
        label={a.busy ? "Generating…" : code ? "Generate new code" : "Generate partner code"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            const result = assertResult(await supabase.rpc("bm_regenerate_partner_code")) as {
              partner_code: string;
              expires_at: string;
            };
            setCode(result.partner_code);
            setExpiry(result.expires_at);
            await refresh();
          })
        }
      />
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
    </Card>
  );
}
export function SetupScreen() {
  const { refresh, relationship, setInviteCode, setInviteExpiresAt } = useBM();
  const [code, setCode] = useState("");
  // They already said who they are on the welcome screen — open on that option only.
  const [only, setOnly] = useState(() => entranceHint());

  const a = useAction();
  const joinAction = useAction();
  const busy = a.busy || joinAction.busy;
  if (relationship)
    return (
      <Page>
        <Heading title="Your lair is ready" eyebrow="The door is open" />
        <PartnerCode />
        <Action label="Enter the lair" onPress={() => router.replace(R.home)} />
      </Page>
    );
  return (
    <Page>
      <Heading
        eyebrow="Strictly for two"
        title="It takes two."
        subtitle="He builds the room. She gets the key. Nobody walks in unless they truly want to."
        icon="Flame"
      />
      {only !== "wife" && (
        <Card>
          <Text className="text-h3">For the Husband</Text>
          <Hint>
            Build your private world and you become the Husband. Then send your Wife a secret code
            only she can use.
          </Hint>
          <Action
            label={a.busy ? "One sec…" : "Build our hideaway"}
            disabled={busy}
            onPress={() =>
              void a.run(async () => {
                const result = assertResult(await supabase.rpc("bm_create_relationship")) as {
                  partner_code: string;
                  expires_at: string;
                };
                setInviteCode(result.partner_code);
                setInviteExpiresAt(result.expires_at);
                await refresh();
                router.replace(R.partner);
              })
            }
          />
          <ErrorBox message={a.error} />
        </Card>
      )}
      {only !== "husband" && (
        <Card>
          <Text className="text-h3">For the Wife</Text>
          <Hint>
            Enter the code he gave you and you’re his Wife in here. Later, in your profile, you pick
            what you’re called (Wife, Slave, Sub or Hoe) and what he’s called (Husband, Master, Sir
            or Daddy). Two people per space, one space per person — no threesomes.
          </Hint>
          <Field
            label="Partner code"
            value={code}
            onChange={(value) => setCode(value.replace(/\s/g, "").toUpperCase())}
            maxLength={64}
            placeholder="The 32-character code he slipped you"
          />
          <ErrorBox message={joinAction.error} />
          <Action
            label={joinAction.busy ? "Linking…" : "Join my Husband"}
            disabled={busy}
            onPress={() =>
              void joinAction.run(async () => {
                const clean = code.replace(/\s/g, "").toUpperCase();
                if (!/^[0-9A-F]{32}$/.test(clean))
                  throw new Error("That’s not the whole code. All 32 characters count.");
                const result = await supabase.rpc("bm_join_relationship", { join_code: clean });
                if (result.error) {
                  if (/invalid.*code|relationship is unavailable/i.test(result.error.message))
                    throw new Error(
                      "That code is wrong, expired, or already used. Ask your Husband — nicely — for a new one.",
                    );
                  throw new Error(result.error.message);
                }
                await refresh();
                router.replace(R.host);
              })
            }
          />
        </Card>
      )}
      {!!only && (
        <Action
          label={only === "husband" ? "I have a code from him instead" : "I’m the husband instead"}
          secondary
          disabled={busy}
          onPress={() => setOnly(null)}
        />
      )}
      <Hint>
        Only join if you genuinely want to. Either of you can end it from Settings, no questions
        asked.
      </Hint>
      <Action
        label="Log out"
        secondary
        onPress={() =>
          void a.run(async () => {
            // This device only; a partner's or other devices' sessions are left alone.
            assertResult(await supabase.auth.signOut({ scope: "local" }));
          })
        }
      />
    </Page>
  );
}
