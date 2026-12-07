import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { Hint, SmallButton, Text } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { type Photo, photoUrl, pickPhoto } from "~/lib/bm/photos";
import { useBM } from "~/lib/bm/provider";
import { sharedPending } from "~/lib/bm/shared-pending";
const pendingPhoto = sharedPending<string>();

/**
 * Quiet, optional [Add photo] control. Nothing is asked of the camera or library until it is
 * tapped; a denied permission or cancelled picker leaves the form exactly as it was.
 */
export function AddPhoto({
  value,
  onChange,
  disabled,
  label = "Add photo",
}: {
  value: Photo | null;
  onChange: (photo: Photo | null) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [choosing, setChoosing] = useState(false);
  const [note, setNote] = useState("");
  async function choose(source: "camera" | "library") {
    setNote("");
    try {
      const photo = await pickPhoto(source);
      if (photo) {
        onChange(photo);
        setChoosing(false);
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That didn’t work. You can still send without a photo.");
    }
  }
  if (value)
    return (
      <View className="flex-row items-center gap-3">
        <Image
          source={{ uri: value.uri }}
          style={styles.thumb}
          contentFit="cover"
          cachePolicy="none"
          allowDownscaling
          accessibilityLabel="Attached photo"
        />
        <Text className="flex-1 text-caption text-muted-foreground">Photo attached</Text>
        <SmallButton
          icon="X"
          label="Remove"
          accessibilityLabel="Remove photo"
          disabled={disabled}
          onPress={() => onChange(null)}
        />
      </View>
    );
  return (
    <View className="gap-2">
      {choosing ? (
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="Camera"
            label="Take a photo"
            disabled={disabled}
            onPress={() => void choose("camera")}
          />
          <SmallButton
            icon="Image"
            label="From library"
            disabled={disabled}
            onPress={() => void choose("library")}
          />
          <SmallButton icon="X" label="Never mind" onPress={() => setChoosing(false)} />
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label + " (optional)"}
          disabled={disabled}
          onPress={() => setChoosing(true)}
          className="flex-row items-center gap-2 self-start rounded-full border border-dashed border-border px-4 py-2.5 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <LucideIcon name="ImagePlus" className="h-4 w-4 text-muted-foreground" />
          <Text className="text-caption text-muted-foreground">{label + " · optional"}</Text>
        </Pressable>
      )}
      {!!note && <Hint>{note}</Hint>}
    </View>
  );
}

/**
 * Private photo on a submission card. Renders nothing when there is no photo; loads a
 * short-lived signed URL while the screen is in view.
 */
export function PhotoView({ path, height = 220 }: { path: string | null | undefined; height?: number }) {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  if (!uid || !rid || !path?.startsWith(rid + "/")) return null;
  return <ScopedPhoto key={JSON.stringify([uid,rid,path])} scope={uid + ":" + rid} path={path} height={height} />;
}
function ScopedPhoto({ scope, path, height }: {scope:string; path:string; height:number}) {
  const { theme } = useTheme();
  const [loaded, setLoaded] = useState<{ path: string; url: string } | null>(null);
  const url = loaded?.path === path ? loaded?.url ?? "" : "";
  const [failed, setFailed] = useState(false);
  const [drawn,setDrawn]=useState(false);
  const request = useRef(0);
  const focused = useRef(false);
  const load = useCallback(() => {
    if (!path || !focused.current) return;
    const ticket = ++request.current;
    setFailed(false);
    setDrawn(false);
    pendingPhoto(scope + ":" + path, () => photoUrl(path))
      .then((next) => {
        if (ticket === request.current && focused.current) setLoaded({ path, url: next });
      })
      .catch(() => {
        if (ticket === request.current && focused.current) setFailed(true);
      });
  }, [path, scope]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      load();
      return () => {
        focused.current = false;
        request.current++;
        setLoaded(null);
      };
    }, [load]),
  );
  if (!path) return null;
  return (
    <View
      style={[styles.photo, { height }]}
      className="items-center justify-center overflow-hidden bg-muted"
    >
      {!!url && (
        <Image
          source={{ uri: url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="none"
          allowDownscaling
          accessibilityLabel="Attached photo"
          onLoad={()=>{if(focused.current)setDrawn(true);}}
          onError={() => {
            if(!focused.current)return;
            setLoaded(null);
            setDrawn(false);
            setFailed(true);
          }}
        />
      )}
      {!drawn && !failed && <ActivityIndicator color={theme.colors.primary} />}
      {failed && (
        <Pressable accessibilityRole="button" onPress={load} className="p-4">
          <Hint>Tap to load the photo again.</Hint>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 56, height: 56, borderRadius: 12 },
  photo: { width: "100%", borderRadius: 16 },
});
