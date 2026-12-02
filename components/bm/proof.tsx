import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { ErrorBox, Eyebrow, Hint, SmallButton } from "./ui";
import { useTheme } from "~/theming/ThemeProvider";
import { type ProofAsset, type ProofType, pickProof, proofUrl } from "~/lib/bm/proof";

function Media({ uri, type }: { uri: string; type: ProofType }) {
  const player = useVideoPlayer(type === "video" ? uri : null, (p) => {
    p.loop = false;
  });
  return (
    <View className="overflow-hidden rounded-2xl border border-primary/40 bg-muted">
      {type === "video" ? (
        <VideoView
          player={player}
          style={styles.media}
          nativeControls
          contentFit="contain"
          accessibilityLabel="Proof video"
        />
      ) : (
        <Image
          source={{ uri }}
          style={styles.media}
          contentFit="contain"
          accessibilityLabel="Proof photo"
        />
      )}
    </View>
  );
}

/**
 * Wife-side picker for penance: take or choose a photo/video, preview it, swap or remove it.
 * Optional — she can pay her penance without one.
 */
export function ProofPicker({
  value,
  onChange,
  disabled,
}: {
  value: ProofAsset | null;
  onChange: (asset: ProofAsset | null) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState("");
  async function choose(source: "camera" | "library") {
    setError("");
    try {
      const asset = await pickProof(source);
      if (asset) onChange(asset);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn’t work. You can still pay without it.");
    }
  }
  return (
    <View className="gap-3">
      <Eyebrow>Photo or video · optional</Eyebrow>
      {value ? (
        <>
          <Media uri={value.uri} type={value.type} />
          <Hint>{value.type === "video" ? "Video attached." : "Photo attached."} Looking good.</Hint>
        </>
      ) : (
        <Hint>Show him, if you like — a photo or a video up to 60 seconds.</Hint>
      )}
      <View className="flex-row flex-wrap gap-2">
        <SmallButton
          icon="Camera"
          label={value ? "Retake" : "Camera"}
          disabled={disabled}
          onPress={() => void choose("camera")}
        />
        <SmallButton
          icon="Images"
          label={value ? "Swap it" : "Library"}
          disabled={disabled}
          onPress={() => void choose("library")}
        />
        {!!value && (
          <SmallButton
            icon="X"
            label="Remove"
            accessibilityLabel="Remove proof"
            disabled={disabled}
            onPress={() => onChange(null)}
          />
        )}
      </View>
      <ErrorBox message={error} />
    </View>
  );
}

/** Shows stored proof to both partners via a short-lived signed URL. */
export function ProofViewer({ path, type }: { path: string; type: string | null }) {
  const { theme } = useTheme();
  const [uri, setUri] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || uri) return;
    let alive = true;
    proofUrl(path)
      .then((u) => alive && setUri(u))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [open, path, uri]);
  const kind: ProofType = type === "video" ? "video" : "photo";
  if (!open)
    return (
      <View className="flex-row">
        <SmallButton
          label={kind === "video" ? "Watch the video" : "See the photo"}
          icon={kind === "video" ? "Play" : "Eye"}
          onPress={() => setOpen(true)}
        />
      </View>
    );
  return (
    <View className="gap-2">
      {uri ? (
        <Media uri={uri} type={kind} />
      ) : error ? (
        <ErrorBox message={error} />
      ) : (
        <ActivityIndicator color={theme.colors.primary} />
      )}
      <View className="flex-row">
        <SmallButton
          label="Hide it"
          icon="EyeOff"
          onPress={() => {
            // Signed links expire after an hour; fetch a fresh one next time.
            setOpen(false);
            setUri("");
            setError("");
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  media: { width: "100%", aspectRatio: 4 / 5 },
});
