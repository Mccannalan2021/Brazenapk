import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { ErrorBox, Hint, SmallButton, useAction } from "./ui";
import { alertPhotoUrl, validAlertPhotoPath } from "~/lib/bm/alert-proof";
import { type Photo, uploadPhoto } from "~/lib/bm/photos";
import { AddPhoto, PhotoView } from "./photo";
import { useTheme } from "~/theming/ThemeProvider";
/**
 * Private photo proof. It loads by itself while the screen is in view (a 5-minute signed URL),
 * shows a placeholder of the same size while loading, and can be hidden with a tap.
 */
export function AlertPhotoViewer({
  path,
  relationshipId,
  authorId,
  alertId,
  bucket,
}: {
  path: string;
  relationshipId: string;
  authorId: string;
  alertId: string;
  /** Private bucket holding the photo; defaults to alert proof. */
  bucket?: string;
}) {
  const { theme } = useTheme();
  const [url, setUrl] = useState("");
  const [hidden, setHidden] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const a = useAction();
  const load = useCallback(() => {
    setDrawn(false);
    void a.run(async () => {
      if (!validAlertPhotoPath(path, relationshipId, authorId, alertId))
        throw new Error("This photo’s reference is invalid.");
      setUrl(await alertPhotoUrl(path, bucket));
    });
  }, [path, relationshipId, authorId, alertId, bucket]);
  // Fresh link each time the screen comes into view; drop it when leaving (links expire).
  useFocusEffect(
    useCallback(() => {
      if (!hidden) load();
      return () => setUrl("");
    }, [hidden, load]),
  );
  if (hidden)
    return (
      <View className="flex-row items-center justify-between gap-2">
        <Hint>Photo proof hidden</Hint>
        <SmallButton icon="Eye" label="Show photo" onPress={() => setHidden(false)} />
      </View>
    );
  return (
    <View className="gap-2">
      <View style={styles.photo} className="items-center justify-center overflow-hidden bg-muted">
        {!!url && (
          <Image
            source={{ uri: url }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="none"
            accessibilityLabel="Photo proof"
            onLoad={() => setDrawn(true)}
            onError={() => {
              setUrl("");
              void a.run(async () => {
                throw new Error("The photo couldn’t be displayed.");
              });
            }}
          />
        )}
        {!drawn && !a.error && <ActivityIndicator color={theme.colors.primary} />}
        {!!a.error && (
          <Pressable accessibilityRole="button" onPress={load} className="p-4">
            <Hint>Tap to try loading the photo again.</Hint>
          </Pressable>
        )}
      </View>
      <ErrorBox message={a.error} />
      <View className="flex-row items-center justify-between gap-2">
        <Hint>Private to the two of you</Hint>
        <SmallButton icon="EyeOff" label="Hide" onPress={() => setHidden(true)} />
      </View>
    </View>
  );
}

/**
 * Optional photo on a form that may already have one saved. Shows the saved photo with
 * Remove / Replace, otherwise the quiet Add photo control. Nothing uploads until the form saves.
 */
export function PhotoField({
  saved,
  photo,
  onPhoto,
  onRemoveSaved,
  disabled,
  label = "Add a photo",
}: {
  /** Saved storage path, already checked with validPhotoPath. */
  saved?: string | null;
  photo: Photo | null;
  onPhoto: (photo: Photo | null) => void;
  onRemoveSaved: () => void;
  disabled?: boolean;
  label?: string;
}) {
  if (saved && !photo)
    return (
      <View className="gap-2">
        <PhotoView path={saved} height={180} />
        <View className="flex-row flex-wrap items-start gap-2">
          <SmallButton
            icon="Trash2"
            label="Remove photo"
            disabled={disabled}
            onPress={onRemoveSaved}
          />
          <AddPhoto value={null} onChange={onPhoto} disabled={disabled} label="Replace" />
        </View>
      </View>
    );
  return <AddPhoto value={photo} onChange={onPhoto} disabled={disabled} label={label} />;
}

/**
 * Uploads an optional photo once per picked file (a retry reuses the same path) and never
 * throws: a failed upload returns `failed` so the form can still save without the photo.
 */
export function usePhotoUpload() {
  const last = useRef<{ photo: Photo; path: string } | null>(null);
  return useCallback(
    async (rid: string, uid: string, photo: Photo): Promise<{ path: string | null; failed: boolean }> => {
      if (last.current?.photo === photo) return { path: last.current.path, failed: false };
      try {
        const path = await uploadPhoto(rid, uid, photo);
        last.current = { photo, path };
        return { path, failed: false };
      } catch {
        return { path: null, failed: true };
      }
    },
    [],
  );
}

const styles = StyleSheet.create({ photo: { width: "100%", height: 260, borderRadius: 16 } });
