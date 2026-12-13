import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { useFocusEffect } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Field,
  Heading,
  Hint,
  Page,
  Sheet,
  Text,
  formatDate,
  useAction,
  MenuGroup,
  NavigationRow,
  plural,
} from "./ui";
import { router } from "expo-router";
import { R } from "~/lib/bm/routes";
import { Input } from "~/components/ui/input";
import LucideIcon from "~/lib/icons/LucideIcon";
import { memberName, useBM } from "~/lib/bm/provider";
import { partLabel, regionsFor } from "~/lib/bm/body";
import { isNotSetUp } from "~/lib/bm/intimacy";
import {
  bodyMediaUrl,
  deleteBodyMedia,
  loadMedia,
  pickBodyMedia,
  uploadBodyMedia,
  type BodyMedia,
  type MediaAsset,
} from "~/lib/bm/media";
import { useTheme } from "~/theming/ThemeProvider";
import { MediaDutyCard } from "./media-duty";
import {WidgetDeck} from "./lair-widgets";
function PrivateVideo({uri}:{uri:string}){
 const player=useVideoPlayer(uri);
 useFocusEffect(useCallback(()=>()=>{player.pause();},[player]));
 return <VideoView player={player} nativeControls contentFit="contain" style={styles.media} accessibilityLabel="Private video"/>;
}
export function MediaPreview({uri,type}:{uri:string;type:"photo"|"video"}){
 return <View className="overflow-hidden rounded-2xl bg-muted">
 {type==="video"?<PrivateVideo key={uri} uri={uri}/>:<Image source={{uri}} contentFit="contain" cachePolicy="none" allowDownscaling style={styles.media} accessibilityLabel="Private photo"/>}
 </View>;
}
function StoredMedia({ item, reload }: { item: BodyMedia; reload: () => Promise<void> }) {
  const bm = useBM(),
    a = useAction();
  const [uri, setUri] = useState("");
  const [confirm, setConfirm] = useState(false);
  useFocusEffect(useCallback(()=>()=>setUri(""),[]));
  useEffect(() => {
    if (!uri) return;
    const timer = setTimeout(() => setUri(""), 240000);
    return () => clearTimeout(timer);
  }, [uri]);
  return (
    <Card>
      <Hint>
        {"Added by " +
          memberName(bm.relationship, item.uploader_id) +
          " · " +
          formatDate(item.created_at)}
      </Hint>
      {!!item.caption && <Text>{item.caption}</Text>}
      {!!uri && <MediaPreview uri={uri} type={item.media_type} />}
      <ErrorBox message={a.error} />
      <Action
        label={uri ? "Hide media" : item.media_type === "video" ? "Watch video" : "View photo"}
        secondary
        disabled={a.busy}
        onPress={() =>
          uri ? setUri("") : void a.run(async () => setUri(await bodyMediaUrl(item.storage_path)))
        }
      />
      {item.uploader_id === bm.session?.user.id && (
        <>
          {confirm ? (
            <>
              <Hint>Remove this upload from your shared library?</Hint>
              <Action
                label="Remove permanently"
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await deleteBodyMedia(item.id, item.storage_path);
                    setUri("");
                    await reload();
                  })
                }
              />
              <Action
                label="Keep it"
                secondary
                disabled={a.busy}
                onPress={() => setConfirm(false)}
              />
            </>
          ) : (
            <Action label="Remove my upload" secondary onPress={() => setConfirm(true)} />
          )}
        </>
      )}
    </Card>
  );
}
export function BodyMediaScreen() {
  const bm = useBM(),
    a = useAction(),
    { theme } = useTheme();
  const me = bm.session?.user.id ?? "",
    rid = bm.relationship?.relationship_id ?? "";
  const [subject, setSubject] = useState(me),
    [openRegion, setOpenRegion] = useState(""),
    [part, setPart] = useState(""),
    [search, setSearch] = useState("");
  const [rows, setRows] = useState<BodyMedia[]>([]),
    [loading, setLoading] = useState(true),
    [unavailable, setUnavailable] = useState(false),
    [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false),
    [asset, setAsset] = useState<MediaAsset | null>(null),
    [caption, setCaption] = useState("");
  const lock = useRef(false),
    ticket = useRef(0);
  const members = bm.relationship?.members ?? [];
  const selected = members.find((m) => m.user_id === subject);
  useEffect(() => {
    setSubject(me);
    setPart("");
    setAsset(null);
    setCaption("");
  }, [me, rid]);
  const reload = useCallback(async () => {
    const t = ++ticket.current;
    setLoading(true);
    setError("");
    setRows([]);
    setHasMore(false);
    try {
      const data = await loadMedia(rid, subject, part);
      if (t !== ticket.current) return;
      setRows(data);
      setHasMore(data.length === 20);
      setUnavailable(false);
    } catch (e) {
      if (t !== ticket.current) return;
      const msg = e instanceof Error ? e.message : "Couldn’t load media. Try again.";
      setUnavailable(isNotSetUp(msg));
      if (!isNotSetUp(msg)) setError(msg);
    } finally {
      if (t === ticket.current) setLoading(false);
    }
  }, [rid, subject, part]);
  useFocusEffect(
    useCallback(() => {
      void reload();
      return () => {
        ticket.current++;
      };
    }, [reload]),
  );
  const parts = regionsFor(selected?.role === "wife" ? "female" : "male")
    .flatMap((r) => r.parts.map((p) => ({ ...p, region: r.title })))
    .concat([{ key: "other", label: "Other body part", region: "Other" }])
    .filter((p) => p.label.toLowerCase().includes(search.toLowerCase().trim()));
  const regions = [...new Set(parts.map((p) => p.region))];
  async function more() {
    if (lock.current || !hasMore) return;
    lock.current = true;
    const t = ticket.current;
    try {
      const data = await loadMedia(rid, subject, part, rows.length);
      if (t === ticket.current) {
        setRows((prev) => [...prev, ...data]);
        setHasMore(data.length === 20);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t load more. Try again.");
    } finally {
      lock.current = false;
    }
  }
  const setup = (
    <Card>
      <Text className="text-h3">Media uploads are being set up</Text>
      <Hint>
        Your body-part menus are ready. Private photo and video saving needs the shared backend
        setup before uploads can be enabled. No media has been uploaded.
      </Hint>
    </Card>
  );
  function openPart(key: string) {
    setPart(key);
    setAsset(null);
    setCaption("");
  }
  function closePart() {
    if (a.busy) return;
    setPart("");
    setAsset(null);
    setCaption("");
  }
  return (
    <Page>
      <Heading title="Our media" subtitle="Two partners. Your own private collections." />
      {/* Media is Body Parts (below) and Photos, the shared albums (contract B6). */}
      <WidgetDeck id="media-tools" title="Media tools" widgets={[
        {id:"album-navigation",title:"Photo albums",fixed:true,content:<MenuGroup><NavigationRow icon="Images" title="Photos" subtitle="Shared private albums" onPress={()=>router.push(R.albums)}/></MenuGroup>},
        {id:"media-privacy",title:"Collection privacy",halfSafe:true,content:<Card><Text className="text-h6">Private collection</Text><Hint>Media opens only when you select it. Review permissions before sharing, and remove your own uploads when needed.</Hint></Card>}
      ]}/>
      <MediaDutyCard version={rows.length + ":" + part + ":" + subject} />
      <Choice
        label="Whose collection?"
        choices={members.map((m) => memberName(bm.relationship, m.user_id))}
        value={memberName(bm.relationship, subject)}
        display={(name) =>
          members.find((m) => memberName(bm.relationship, m.user_id) === name)?.user_id === me
            ? "Mine"
            : name + "’s"
        }
        onChange={(name) => {
          const m = members.find((m) => memberName(bm.relationship, m.user_id) === name);
          if (m) {
            setSubject(m.user_id);
            setAsset(null);
            setCaption("");
          }
        }}
      />
      {unavailable && setup}
      {!part && <ErrorBox message={error} />}
      <View className="gap-3">
        <Input
          accessibilityLabel="Find a body part"
          value={search}
          onChangeText={setSearch}
          placeholder="Find a body part — lips, hands…"
          autoCorrect={false}
          className="h-11 rounded-full bg-card px-4"
        />
        {!parts.length ? (
          <Hint>No matching body parts. Try another search.</Hint>
        ) : search.trim() ? (
          <PartChips parts={parts} onOpen={openPart} />
        ) : (
          <MenuGroup>
            {regions.map((r) => {
              const open = openRegion === r;
              const inRegion = parts.filter((p) => p.region === r);
              return (
                <View key={r}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={r + ", " + plural(inRegion.length, "body part")}
                    onPress={() => setOpenRegion(open ? "" : r)}
                    className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
                  >
                    <Text className="flex-1 text-h6">{r}</Text>
                    <LucideIcon
                      name={open ? "ChevronUp" : "ChevronDown"}
                      className="h-4 w-4 text-muted-foreground"
                    />
                  </Pressable>
                  {open && (
                    <View className="px-4 pb-4">
                      <PartChips parts={inRegion} onOpen={openPart} />
                    </View>
                  )}
                </View>
              );
            })}
          </MenuGroup>
        )}
      </View>
      <Sheet
        open={!!part}
        onClose={closePart}
        title={part ? partLabel(part) : ""}
        eyebrow={memberName(bm.relationship, subject) + "’s collection"}
      >
        {loading && <ActivityIndicator color={theme.colors.primary} />}
        <ErrorBox message={error || a.error} />
        {unavailable && setup}
        {!!a.message && <Hint>{a.message}</Hint>}
        <View className="gap-3 rounded-3xl border border-primary/30 bg-card p-4">
          {!!asset && <MediaPreview uri={asset.uri} type={asset.type} />}
          <Field
            label="Caption (optional)"
            value={caption}
            onChange={setCaption}
            maxLength={600}
            placeholder="A little note for this memory"
          />
          <Hint>
            Only upload adults with their permission. Both partners can add media; only the uploader
            can remove it.
          </Hint>
          <Action
            label={asset ? "Choose a different photo or video" : "Choose photo or video"}
            icon="Images"
            secondary
            disabled={loading || unavailable || !!error || a.busy}
            onPress={() =>
              void a.run(async () => {
                const x = await pickBodyMedia();
                if (x) setAsset(x);
              })
            }
          />
          {!!asset && (
            <>
              <Action
                label={a.busy ? "Uploading…" : "Upload to our media"}
                disabled={a.busy || unavailable || loading || !!error}
                onPress={() =>
                  void a.run(async () => {
                    await uploadBodyMedia(rid, subject, me, part, caption, asset);
                    setAsset(null);
                    setCaption("");
                    await reload();
                    a.setMessage("Your media is shared.");
                  })
                }
              />
              <Action
                label="Discard selection"
                secondary
                disabled={a.busy}
                onPress={() => setAsset(null)}
              />
            </>
          )}
        </View>
        {!loading && !unavailable && !error && rows.length === 0 && (
          <Hint>No media here yet. Add a photo or short video together.</Hint>
        )}
        {rows.map((item) => (
          <StoredMedia key={item.id} item={item} reload={reload} />
        ))}
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action
              label="Refresh"
              icon="RefreshCw"
              secondary
              disabled={loading}
              onPress={() => void reload()}
            />
          </View>
          {hasMore && (
            <View className="flex-1">
              <Action label="Load more" secondary onPress={() => void more()} />
            </View>
          )}
        </View>
      </Sheet>
    </Page>
  );
}
const styles = StyleSheet.create({ media: { width: "100%", aspectRatio: 4 / 5 } });

function PartChips({
  parts,
  onOpen,
}: {
  parts: { key: string; label: string }[];
  onOpen: (key: string) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {parts.map((p) => (
        <Pressable
          key={p.key}
          accessibilityRole="button"
          accessibilityLabel={p.label + " — open collection"}
          onPress={() => onOpen(p.key)}
          className="h-10 flex-row items-center rounded-full border border-border bg-card px-4 active:bg-muted web:hover:border-primary/50 web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <Text className="text-caption text-foreground">{p.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
