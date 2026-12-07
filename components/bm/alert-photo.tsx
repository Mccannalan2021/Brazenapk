import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { randomUUID } from "expo-crypto";
import { useBM } from "~/lib/bm/provider";
import { ErrorBox, Hint, SmallButton } from "./ui";
import { alertPhotoUrl, validAlertPhotoPath, type PhotoUploadStage } from "~/lib/bm/alert-proof";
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
  const bm=useBM();
  const uid=bm.session?.user.id;
  const rid=bm.relationship?.relationship_id;
  if(!uid||rid!==relationshipId||!validAlertPhotoPath(path,relationshipId,authorId,alertId))return null;
  return <ScopedAlertPhoto key={JSON.stringify([uid,rid,path,bucket])} path={path} relationshipId={relationshipId} authorId={authorId} alertId={alertId} bucket={bucket}/>;
}
function ScopedAlertPhoto({path,relationshipId,authorId,alertId,bucket}:{path:string;relationshipId:string;authorId:string;alertId:string;bucket?:string}){
  const { theme } = useTheme();
  const [url, setUrl] = useState("");
  const generation=useRef(0);
  const focused=useRef(false);
  const [hidden, setHidden] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [error,setError]=useState("");
  const load = useCallback(() => {
    if(!focused.current)return;
    const ticket=++generation.current;
    setDrawn(false);setError("");setUrl("");
    if(!validAlertPhotoPath(path,relationshipId,authorId,alertId)){setError("This photo’s reference is invalid.");return;}
    void alertPhotoUrl(path,bucket).then(next=>{
      if(focused.current&&ticket===generation.current)setUrl(next);
    }).catch(()=>{
      if(focused.current&&ticket===generation.current)setError("Couldn’t load the private photo. Try again.");
    });
  }, [path, relationshipId, authorId, alertId, bucket]);
  // Fresh link each time the screen comes into view; drop it when leaving (links expire).
  useFocusEffect(
    useCallback(() => {
      focused.current=true;
      if (!hidden) load();
      return () => {focused.current=false;generation.current++;setUrl("");};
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
            allowDownscaling
            accessibilityLabel="Photo proof"
            onLoad={() => setDrawn(true)}
            onError={() => {
              setUrl("");
              setError("The photo couldn’t be displayed.");
            }}
          />
        )}
        {!drawn && !error && <ActivityIndicator color={theme.colors.primary} />}
        {!!error && (
          <Pressable accessibilityRole="button" onPress={load} className="p-4">
            <Hint>Tap to try loading the photo again.</Hint>
          </Pressable>
        )}
      </View>
      <ErrorBox message={error} />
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
  const last = useRef<{ photo: Photo; rid:string; uid:string; id:string; path: string|null; pending?:Promise<{path:string|null;failed:boolean}> } | null>(null);
  const [stage,setStage]=useState<PhotoUploadStage|null>(null);
  const upload=useCallback(
    async (rid: string, uid: string, photo: Photo): Promise<{ path: string | null; failed: boolean }> => {
      // Same file and scope use the same immutable upload path, including a lost response.
      if(last.current?.photo!==photo||last.current.rid!==rid||last.current.uid!==uid)
        last.current={photo,rid,uid,id:randomUUID(),path:null};
      const entry=last.current;
      if(entry.path)return {path:entry.path,failed:false};
      if(entry.pending)return entry.pending;
      const work=uploadPhoto(rid,uid,photo,entry.id,next=>{if(last.current===entry)setStage(next);}).then(path=>{
        entry.path=path;
        return {path,failed:false};
      }).catch(()=>({path:null,failed:true})).finally(()=>{entry.pending=undefined;if(last.current===entry)setStage(null);});
      entry.pending=work;
      return work;
    },
    [],
  );
  return React.useMemo(()=>Object.assign((rid:string,uid:string,photo:Photo)=>upload(rid,uid,photo),{stage}),[upload,stage]);
}

const styles = StyleSheet.create({ photo: { width: "100%", height: 260, borderRadius: 16 } });
