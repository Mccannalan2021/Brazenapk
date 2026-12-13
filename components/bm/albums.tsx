import React, { useEffect, useMemo, useState } from "react";
import {WidgetDeck} from "./lair-widgets";
import {archiveMatches} from "~/lib/bm/archive-search";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import {
  Action,
  Card,
  ErrorBox,
  Field,
  Heading,
  Hint,
  Loading,
  MenuGroup,
  NavigationRow,
  Page,
  Sheet,
  SmallButton,
  Text,
  formatDate,
  plural,
  useAction,
} from "./ui";
import { MediaPreview } from "./media";
import LucideIcon from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { memberName, useBM } from "~/lib/bm/provider";
import { dataKey, queryClient } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { type MediaAsset, pickBodyMedia } from "~/lib/bm/media";
import { addToAlbum, albumMediaUrl, removeFromAlbum, saveAlbum } from "~/lib/bm/albums";
import type { Tables } from "~/lib/bm-database";

type Album = Tables<"bm_media_albums">;
type Item = Tables<"bm_media_items">;

/** /albums — Media → Photos: the couple's private albums (switched couples). */
export function AlbumsScreen() {
  const bm = useBM();
  return <ScopedAlbums key={JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id])}/>;
}
function ScopedAlbums(){
  const bm=useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const key = dataKey(uid, rid, "albums");
  const poll = usePoll(30000);
  const q = useQuery({
    queryKey: key,
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: async () => {
      const [albums, items] = await Promise.all([
        supabase.from("bm_media_albums").select("*").eq("relationship_id", rid).order("created_at"),
        supabase
          .from("bm_media_items")
          .select("*")
          .eq("relationship_id", rid)
          .order("created_at", { ascending: false })
          .limit(1000),
      ]);
      return { albums: assertResult(albums) ?? [], items: assertResult(items) ?? [] };
    },
  });
  const reload = () => queryClient.invalidateQueries({ queryKey: key });
  const [open, setOpen] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; title: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const a = useAction();
  const [search,setSearch]=useState("");
  const counts=useMemo(()=>{const m=new Map<string,number>();for(const item of q.data?.items??[])m.set(item.album_id,(m.get(item.album_id)??0)+1);return m;},[q.data?.items]);
  const albums = useMemo(()=>(q.data?.albums??[]).filter(x=>(showArchived||!x.archived)&&archiveMatches(search,x.title)),[q.data?.albums,showArchived,search]);
  const album = q.data?.albums.find((x) => x.id === open) ?? null;
  return (
    <Page>
      <Heading
        eyebrow="Our media"
        title="Photos"
        subtitle="Private albums for the two of you. Nothing here is ever public."
      />
      {!q.data ? (
        <Loading
          error={q.error ? (q.error as Error).message : ""}
          onRetry={async () => {
            await q.refetch();
          }}
        />
      ) : album ? (
        <AlbumView
          album={album}
          items={q.data.items.filter((i) => i.album_id === album.id)}
          onBack={() => setOpen(null)}
          onRename={() => setNaming({ id: album.id, title: album.title })}
          reload={reload}
        />
      ) : (
        <>
          <Action
            icon="FolderPlus"
            label="New album"
            onPress={() => setNaming({ id: null, title: "" })}
          />
          <WidgetDeck id="album-tools" title="Album tools" widgets={[
            {id:"album-search",title:"Find albums",fixed:true,content:<Card><Field label="Search album names" value={search} onChange={setSearch} maxLength={100}/><Hint>{albums.length} of {q.data.albums.length} loaded albums</Hint>{!!search&&<Action secondary label="Clear search" onPress={()=>setSearch("")}/>}</Card>},
            {id:"album-summary",title:"Collection overview",halfSafe:true,content:<Card><Text className="text-h5">{q.data.albums.length} albums</Text><Hint>{q.data.items.length} loaded items{q.data.items.length===1000?" (list limit reached)":""} · no media is opened for this summary.</Hint></Card>}
          ]}/>
          {albums.length ? (
            <MenuGroup>
              {albums.map((x) => {
                const n = counts.get(x.id)??0;
                return (
                  <NavigationRow
                    key={x.id}
                    icon={x.archived ? "Archive" : "Images"}
                    title={x.title}
                    subtitle={plural(n, "item") + (x.archived ? " · archived" : "")}
                    onPress={() => setOpen(x.id)}
                  />
                );
              })}
            </MenuGroup>
          ) : (
            <Card>
              <Text className="text-h4">{q.data.albums.length?"No matching albums.":"No albums yet."}</Text>
              <Hint>{q.data.albums.length?"Clear search or show archived albums.":"Start an album for your favourite memories."}</Hint>
            </Card>
          )}
          {q.data.albums.some((x) => x.archived) && (
            <View className="flex-row">
              <SmallButton
                icon="Archive"
                label={showArchived ? "Hide archived" : "Show archived"}
                onPress={() => setShowArchived((v) => !v)}
              />
            </View>
          )}
        </>
      )}
      <Sheet
        open={!!naming}
        onClose={() => setNaming(null)}
        eyebrow="Photos"
        title={naming?.id ? "Rename album" : "New album"}
      >
        {!!naming && (
          <>
            <Field
              label="Album name"
              value={naming.title}
              onChange={(title) => setNaming({ ...naming, title })}
              maxLength={80}
              placeholder="Hotel weekend"
            />
            <ErrorBox message={a.error} />
            <Action
              icon="Check"
              label={a.busy ? "Saving…" : "Save"}
              disabled={a.busy || !naming.title.trim()}
              onPress={() =>
                void a.run(async () => {
                  const saved = await saveAlbum(naming.id, naming.title, !!album?.archived);
                  await reload();
                  setNaming(null);
                  if (!naming.id && saved) setOpen(saved.id);
                })
              }
            />
            {!!naming.id && (
              <Action
                secondary
                icon="Archive"
                label={album?.archived ? "Bring it back" : "Archive it"}
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await saveAlbum(naming.id, naming.title, !album?.archived);
                    await reload();
                    setNaming(null);
                    setOpen(null);
                  })
                }
              />
            )}
          </>
        )}
      </Sheet>
    </Page>
  );
}

function AlbumView({
  album,
  items,
  onBack,
  onRename,
  reload,
}: {
  album: Album;
  items: Item[];
  onBack: () => void;
  onRename: () => void;
  reload: () => Promise<void>;
}) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const a = useAction();
  const [asset, setAsset] = useState<MediaAsset | null>(null);
  const [caption, setCaption] = useState("");
  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <SmallButton icon="ChevronLeft" label="All albums" onPress={onBack} />
        <SmallButton icon="Pencil" label="Rename" onPress={onRename} />
      </View>
      <Text accessibilityRole="header" className="text-h2">
        {album.title}
      </Text>
      {!album.archived && (
        <Card>
          {asset ? (
            <>
              <MediaPreview uri={asset.uri} type={asset.type} />
              <Field
                label="Caption · optional"
                value={caption}
                onChange={setCaption}
                maxLength={600}
              />
              <ErrorBox message={a.error} />
              <Action
                icon="Upload"
                label={a.busy ? "Adding…" : "Add to " + album.title}
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await addToAlbum(rid, album.id, me, asset, caption);
                    setAsset(null);
                    setCaption("");
                    await reload();
                  })
                }
              />
              <Action secondary label="Choose another" onPress={() => setAsset(null)} />
            </>
          ) : (
            <>
              <ErrorBox message={a.error} />
              <Action
                icon="ImagePlus"
                label="Add a photo or video"
                onPress={() =>
                  void a.run(async () => {
                    const picked = await pickBodyMedia();
                    if (picked) setAsset(picked);
                  })
                }
              />
            </>
          )}
        </Card>
      )}
      {items.length ? (
        items.map((i) => <AlbumItem key={i.id} item={i} reload={reload} />)
      ) : (
        <Hint>Empty, for now.</Hint>
      )}
    </View>
  );
}

function AlbumItem({ item, reload }: { item: Item; reload: () => Promise<void> }) {
  const bm = useBM();
  const a = useAction();
  const [uri, setUri] = useState("");
  const [confirm, setConfirm] = useState(false);
  // Signed links last five minutes; hide before they expire.
  useEffect(() => {
    if (!uri) return;
    const t = setTimeout(() => setUri(""), 240000);
    return () => clearTimeout(t);
  }, [uri]);
  const mine = item.uploader_id === bm.session?.user.id;
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={(uri ? "Hide " : "Show ") + item.media_type}
        onPress={() =>
          uri ? setUri("") : void a.run(async () => setUri(await albumMediaUrl(item.storage_path)))
        }
        className="flex-row items-center gap-3"
      >
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
          <LucideIcon
            name={item.media_type === "video" ? "Film" : "Image"}
            className="h-5 w-5 text-secondary-foreground"
          />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-h6" numberOfLines={2}>
            {item.caption || (item.media_type === "video" ? "A video" : "A photo")}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {memberName(bm.relationship, item.uploader_id) + " · " + formatDate(item.created_at)}
          </Text>
        </View>
        <LucideIcon name={uri ? "EyeOff" : "Eye"} className="h-4 w-4 text-muted-foreground" />
      </Pressable>
      {!!uri && <MediaPreview uri={uri} type={item.media_type as "photo" | "video"} />}
      <ErrorBox message={a.error} />
      {mine &&
        (confirm ? (
          <View className="flex-row flex-wrap gap-2">
            <SmallButton
              danger
              icon="Trash2"
              label="Remove it"
              disabled={a.busy}
              onPress={() =>
                void a.run(async () => {
                  await removeFromAlbum(item.id, item.storage_path);
                  await reload();
                })
              }
            />
            <SmallButton icon="X" label="Keep it" onPress={() => setConfirm(false)} />
          </View>
        ) : (
          <View className="flex-row">
            <SmallButton icon="Trash2" label="Remove my upload" onPress={() => setConfirm(true)} />
          </View>
        ))}
    </Card>
  );
}
