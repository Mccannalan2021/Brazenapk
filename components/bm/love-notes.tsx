import React from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Action, Card, ErrorBox, Heading, Text, formatWhen, useAction } from "./ui";
import { useBM, memberName } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import type { Tables } from "~/lib/bm-database";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { FeedList, RowButton } from "./feed-parts";
import { R } from "~/lib/bm/routes";

/** Love notes: plain words between the two of them, newest edits first. */
export function LoveNotesScreen() {
  const bm = useBM();
  const d = useData("records");
  const pull = useAction();
  const husband = bm.relationship?.role === "husband";
  const title = "Love notes";
  const data = [...d.loveNotes].sort((x, y) => y.updated_at.localeCompare(x.updated_at));
  const subtitle =
    "Sweet nothings and wicked somethings — whispered between " +
    husbandTitle(bm.relationship) +
    " and " +
    wifeTitle(bm.relationship) +
    ".";
  return (
    <FeedList<Tables<"bm_notes">>
      status={d}
      loadingHeader={<Heading title={title} subtitle={subtitle} />}
      data={data}
      keyExtractor={(x) => String(x.id)}
      onRefresh={() => void pull.run(() => bm.refresh())}
      refreshing={pull.busy}
      contentContainerClassName="pt-3 px-5 pb-12 w-full max-w-2xl self-center gap-3"
      header={
        <>
          <Heading title={title} subtitle={subtitle} />
          <Action
            label="Whisper a love note"
            icon="Plus"
            onPress={() => router.push({ pathname: R.editor, params: { kind: "note" } })}
          />
          <ErrorBox message={d.error || bm.error} />
        </>
      }
      empty={"No love notes yet. Go on, make " + (husband ? "her" : "him") + " blush."}
      footer={null}
      renderItem={({ item }) => (
        <Card>
          <Text className="text-h4">{item.title}</Text>
          <Text
            quote={"Love notes › " + item.title}
            className="text-body leading-6 text-foreground"
          >
            {item.body}
          </Text>
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-caption text-muted-foreground">
              {(item.author_id === bm.session?.user.id
                ? "From you"
                : "From " + memberName(bm.relationship, item.author_id)) +
                " · " +
                formatWhen(item.created_at) +
                (item.updated_at !== item.created_at ? " · edited" : "")}
            </Text>
            {item.author_id === bm.session?.user.id && (
              <RowButton
                icon="Pencil"
                label="Edit"
                accessibilityLabel={"Edit note " + item.title}
                onPress={() =>
                  router.push({ pathname: R.editor, params: { kind: "note", id: item.id } })
                }
              />
            )}
          </View>
        </Card>
      )}
    />
  );
}
