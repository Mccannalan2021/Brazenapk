import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Field,
  Glow,
  Heading,
  Hint,
  Loading,
  Page,
  Text,
  useAction,
  BackBar,
  Meta,
  SmallButton,
  formatDay,
} from "./ui";
import { PhotoView } from "./photo";
import { PhotoField, usePhotoUpload } from "./alert-photo";
import { memberName, useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { TextDraftControls } from "./text-draft";
import { clearTextDraft } from "~/lib/bm/text-draft";
import { randomUUID } from "expo-crypto";
import { type Photo, validPhotoPath } from "~/lib/bm/photos";
import {
  CATEGORIES,
  STATUSES,
  journalData,
  saveJournal,
  type JournalEntry,
  type JournalReview,
  type Note,
} from "~/lib/bm/journal";
/**
 * Experiences. With `header` (inside the Diary) the header renders first in the list and the
 * screen's own big title gives way to its one-line intro.
 */
const INTRO = "What you want to try, what you tried, and what you’d do again.";

export function JournalScreen({ header }: { header?: React.ReactNode } = {}) {
  const bm=useBM();
  return <ScopedJournal key={JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id])} header={header}/>;
}
function ScopedJournal({header}:{header?:React.ReactNode}){
  const bm = useBM();
  const rec = useData("records");
  const invalidate=useInvalidate();
  const newId=useRef(randomUUID());
  const [filter, setFilter] = useState("All");
  const [editing, setEditing] = useState<Note | null>(null);
  const [form, setForm] = useState(false);
  const [reviewing, setReviewing] = useState<Note | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [status, setStatus] = useState(STATUSES[0]);
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [feeling, setFeeling] = useState("Loved it");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [savedPhoto, setSavedPhoto] = useState<string | null>(null);
  const [uploadFailed,setUploadFailed]=useState(false);
  const upload = usePhotoUpload();
  const a = useAction();
  const pull = useAction();
  const rid = bm.relationship?.relationship_id ?? "";
  // Parse a snapshot once. Previously every visible card rescanned the full
  // history for feedback, including unrelated structured records.
  const index=useMemo(()=>{
    const entries: Note[]=[];
    const parsed=new Map<string,JournalEntry|JournalReview>();
    const reviews=new Map<string,Note[]>();
    for(const n of rec.notes){
      if(n.relationship_id!==rid)continue;
      const x=journalData(n.body);
      if(!x)continue;
      parsed.set(n.id,x);
      if(x.type==="experience")entries.push(n);
      else{
        const list=reviews.get(x.entry_id);
        if(list)list.push(n);else reviews.set(x.entry_id,[n]);
      }
    }
    entries.sort((x,y)=>y.updated_at.localeCompare(x.updated_at));
    return {entries,parsed,reviews};
  },[rec.notes,rid]);
  const entries=useMemo(()=>filter==="All"?index.entries:index.entries.filter(n=>{
    const x=index.parsed.get(n.id);return x?.type==="experience"&&x.category===filter;
  }),[index,filter]);
  // "?add=1" (the Diary's add sheet, or an old "/journal?add=1" link) opens a new entry straight away.
  const params = useLocalSearchParams<{ add?: string }>();
  const opened = useRef(false);
  useEffect(() => {
    if (params.add && !opened.current) {
      opened.current = true;
      edit();
    }
  }, [params.add]);
  function edit(n?: Note) {
    newId.current=randomUUID();
    const x = n ? journalData(n.body) : null;
    setEditing(n ?? null);
    setReviewing(null);
    setTitle(n?.title ?? "");
    setCategory(x?.type === "experience" ? x.category : CATEGORIES[0]);
    setStatus(x?.type === "experience" ? x.status : STATUSES[0]);
    setDate(x?.type === "experience" ? x.date : "");
    setNotes(x?.notes ?? "");
    setPhoto(null);
    setUploadFailed(false);
    setSavedPhoto(x?.type === "experience" && validPhotoPath(x.photo, rid) ? x.photo : null);
    a.clear();
    setForm(true);
  }
  function review(n: Note) {
    newId.current=randomUUID();
    const existing = index.reviews.get(n.id)?.find(r=>r.author_id===bm.session?.user.id);
    const x = existing ? journalData(existing.body) : null;
    setEditing(existing ?? null);
    setReviewing(n);
    setFeeling(x?.type === "experience-review" ? x.feeling : "Loved it");
    setNotes(x?.notes ?? "");
    setPhoto(null);
    setUploadFailed(false);
    setSavedPhoto(null);
    a.clear();
    setForm(true);
  }
  async function save(skipPhoto=false) {
    const rid = bm.relationship?.relationship_id,
      me = bm.session?.user.id;
    if (!rid || !me) throw new Error("Sign in to your relationship again.");
    if (reviewing && !notes.trim()) throw new Error("Add a little feedback before saving.");
    if (
      !reviewing &&
      date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date + "T12:00:00Z")) ||
        new Date(date + "T12:00:00Z").toISOString().slice(0, 10) !== date)
    )
      throw new Error("Use a real date in YYYY-MM-DD format, or leave it blank.");
    if (!reviewing && !title.trim()) throw new Error("Give this experience a name first.");
    // Preserve the form and selected file on a failed upload. Saving without
    // the optional replacement is always available as an explicit choice.
    let photoPath=savedPhoto;
    if(!reviewing&&photo&&!skipPhoto){
      const r=await upload(rid,me,photo);
      if(r.path){photoPath=r.path;setUploadFailed(false);}
      else{setUploadFailed(true);throw new Error("Photo upload was not confirmed. Retry, or save the text without the new photo.");}
    }
    const data: JournalEntry | JournalReview = reviewing
      ? {
          type: "experience-review",
          version: 1,
          entry_id: reviewing.id,
          feeling,
          notes: notes.trim(),
        }
      : {
          type: "experience",
          version: 1,
          category,
          status,
          date,
          notes: notes.trim(),
          ...(photoPath ? { photo: photoPath } : {}),
        };
    await saveJournal(
      rid,
      me,
      reviewing ? "Feedback: " + reviewing.title.slice(0, 140) : title,
      data,
      editing?.id,
      newId.current,
    );
    if(!editing&&!reviewing) await clearTextDraft("journal",me,rid).catch(()=>undefined);
    void invalidate("records","activity","notifications","unread");
    setForm(false);
    a.setMessage(
      reviewing
        ? "Your feedback is shared."
        : skipPhoto
          ? "Saved without the new photo."
          : editing
            ? "Your experience is updated."
            : "Added to your experiences.",
    );
  }
  if (form)
    return (
      <Page>
        <Heading
          title={reviewing ? "Your take" : editing ? "Edit experience" : "A new chapter"}
          subtitle={
            reviewing
              ? reviewing.title
              : "A curiosity, a favorite, or something you tried together."
          }
        />
        {!reviewing && (
          <>
            <Field
              label="Experience name"
              value={title}
              onChange={setTitle}
              maxLength={150}
              placeholder="Give it your own name"
            />
            <Choice label="Category" choices={CATEGORIES} value={category} onChange={setCategory} />
            <Choice
              label="Where you’re at"
              choices={STATUSES}
              value={status}
              onChange={setStatus}
            />
            <Field
              label="Date tried (optional)"
              value={date}
              onChange={setDate}
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
          </>
        )}
        {!!reviewing && (
          <Choice
            label="How was it for you?"
            choices={["Loved it", "Liked it", "Unsure", "Not for me"]}
            value={feeling}
            onChange={setFeeling}
          />
        )}
        <Field
          label={reviewing ? "Your feedback" : "Our notes"}
          multiline
          value={notes}
          onChange={setNotes}
          maxLength={4000}
          placeholder="What felt good? What would you change?"
        />
        {!reviewing&&!editing&&<TextDraftControls kind="journal" title={title} detail={notes} disabled={a.busy} onRestore={draft=>{setTitle(draft.title);setNotes(draft.detail);}}/>}
        {!reviewing && (
          <PhotoField
            saved={savedPhoto}
            photo={photo}
            onPhoto={next=>{setPhoto(next);setUploadFailed(false);}}
            onRemoveSaved={() => setSavedPhoto(null)}
            disabled={a.busy}
          />
        )}
        <Hint>
          Both partners can read this. Each person edits only what they wrote. A diary entry is
          never consent for next time.
        </Hint>
        <ErrorBox message={a.error} />
        {!!upload.stage&&<Hint>{upload.stage==="preparing"?"Preparing photo…":"Uploading photo securely…"}</Hint>}
        <Action
          label={a.busy ? upload.stage==="uploading"?"Uploading…":"Saving…" : uploadFailed?"Retry photo and save":"Save to diary"}
          disabled={a.busy}
          onPress={() => void a.run(()=>save())}
        />
        {uploadFailed&&<Action secondary label="Save without new photo" disabled={a.busy} onPress={()=>void a.run(()=>save(true))}/>} 
        <Action label="Cancel" secondary disabled={a.busy} onPress={() => setForm(false)} />
      </Page>
    );
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        data={rec.ready ? entries : []}
        keyExtractor={(n) => n.id}
        refreshing={pull.busy}
        onRefresh={() => void pull.run(() => bm.refresh())}
        contentContainerClassName="px-5 pt-6 pb-12 gap-4 w-full max-w-2xl self-center"
        ListHeaderComponent={
          <View className="gap-4">
            {header ?? <Heading title="Our experiences" subtitle={INTRO} />}
            {!!header && <Hint>{INTRO}</Hint>}
            <Action label="Add an experience" icon="Plus" onPress={() => edit()} />
            <Choice
              label="Browse"
              choices={["All", ...CATEGORIES]}
              value={filter}
              onChange={setFilter}
            />
            <ErrorBox message={rec.error || bm.error || a.error} />
            {!!a.message && <Hint>{a.message}</Hint>}
          </View>
        }
        ListEmptyComponent={
          !rec.ready ? (
            <Loading error={rec.error} onRetry={rec.retry} />
          ) : (
          <Card>
            <Text className="text-h3">Leave room for a first.</Text>
            <Hint>
              Add a position, toy, act, place, or moment of connection in your own words. Both of
              you can add experiences and leave feedback.
            </Hint>
          </Card>
          )
        }
        renderItem={({ item }) => {
          const x=index.parsed.get(item.id);
          if(x?.type!=="experience")return null;
          const reviews=index.reviews.get(item.id)??[];
          return (
            <Card>
              <View className="flex-row items-start justify-between gap-3">
                <Text className="flex-1 text-h4">{item.title}</Text>
                <View className="rounded-full bg-secondary px-2.5 py-1">
                  <Text className="text-caption text-secondary-foreground">{x.status}</Text>
                </View>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Meta icon="Tag" text={x.category} />
                <Meta icon="User" text={memberName(bm.relationship, item.author_id)} />
                {!!x.date && <Meta icon="CalendarHeart" text={formatDay(x.date)} />}
              </View>
              {!!x.notes && (
                <Text
                  quote={"Experiences › " + item.title}
                  className="text-body leading-6 text-muted-foreground"
                  numberOfLines={3}
                >
                  {x.notes}
                </Text>
              )}
              {validPhotoPath(x.photo, rid) && <PhotoView path={x.photo} height={200} />}
              {reviews.slice(0, 2).map((n) => {
                const r=index.parsed.get(n.id);
                return r?.type === "experience-review" ? (
                  <View key={n.id} className="gap-0.5 border-t border-border pt-3">
                    <Text className="text-h6">
                      {memberName(bm.relationship, n.author_id) + ": " + r.feeling}
                    </Text>
                    {!!r.notes && (
                      <Text
                        quote={"Experiences › " + item.title + " › " + r.feeling}
                        className="text-body leading-6 text-muted-foreground"
                      >
                        {r.notes}
                      </Text>
                    )}
                  </View>
                ) : null;
              })}
              <View className="flex-row flex-wrap gap-2">
                <View className="flex-row gap-2">
                  <SmallButton
                    icon="MessageCircleHeart"
                    label={
                      reviews.some((n) => n.author_id === bm.session?.user.id)
                        ? "My take"
                        : "Add my take"
                    }
                    onPress={() => review(item)}
                  />
                  {item.author_id === bm.session?.user.id && (
                    <SmallButton
                      icon="Pencil"
                      label="Edit"
                      accessibilityLabel={"Edit " + item.title}
                      onPress={() => edit(item)}
                    />
                  )}
                </View>
              </View>
            </Card>
          );
        }}
      />
    </SafeAreaView>
  );
}
