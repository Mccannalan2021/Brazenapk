import {WidgetDeck} from "./lair-widgets";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {Pressable,View} from "react-native";
import {router} from "expo-router";
import LucideIcon from "~/lib/icons/LucideIcon";
import {useBM} from "~/lib/bm/provider";
import {useData} from "~/lib/bm/data";
import {authStorage} from "~/lib/bm/storage";
import {R} from "~/lib/bm/routes";
import {dayKey} from "~/lib/bm/calendar";
import {submitBug} from "~/lib/bm/bugs";
import {VERSE_TESTING,WORLDS,QUESTS,verseProgress,dailyQuest,DEFAULT_VERSE,readVersePreferences,type VersePreferences,type WorldId} from "~/lib/bm/brazenverse";
import {Action,Card,Choice,ErrorBox,Eyebrow,Field,Figure,Heading,Hint,Loading,Page,Section,Sheet,SmallButton,Text,useAction} from "./ui";

export function BrazenverseScreen(){
  const bm=useBM();
  const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
  if(!VERSE_TESTING||!uid||!rid||!bm.relationship?.partner_joined)return <Page><Heading title="Brazenverse" eyebrow="IN TESTING" subtitle="Available to linked development accounts."/></Page>;
  return <Verse key={JSON.stringify([uid,rid])} uid={uid} rid={rid}/>;
}
function Verse({uid,rid}:{uid:string;rid:string}){
  const bm=useBM();
  const d=useData("records");
  const pet=useData("pet");
  const members=bm.relationship?.members.map(m=>m.user_id)??[];
  const memberKey=members.join(",");
  const progress=useMemo(()=>verseProgress(d.loveNotes,rid,members),[d.loveNotes,rid,memberKey]);
  const [tab,setTab]=useState("Galaxy");
  const [prefs,setPrefs]=useState<VersePreferences>(DEFAULT_VERSE);
  const [loaded,setLoaded]=useState(false);
  const [localError,setLocalError]=useState("");
  const [offset,setOffset]=useState(0);
  const [feedback,setFeedback]=useState(false);
  const [rating,setRating]=useState("Love it");
  const [details,setDetails]=useState("");
  const [sent,setSent]=useState(false);
  const local=useAction();
  const sendLock=useRef(false);
  const key="bm-brazenverse-v1."+uid+"."+rid;
  useEffect(()=>{
    let alive=true;
    void authStorage.getItem(key).then(raw=>{if(alive){setPrefs(readVersePreferences(raw));setLoaded(true);}}).catch(()=>{if(alive){setLocalError("Local preferences could not be read.");setLoaded(true);}});
    return()=>{alive=false;};
  },[key]);
  async function savePreference(next:VersePreferences){
    await authStorage.setItem(key,JSON.stringify(next));
    setPrefs(next);
  }
  const day=dayKey(new Date());
  const quest=dailyQuest(day,offset);
  const chosen=progress.worlds.find(w=>w.id===prefs.world)??WORLDS[0];
  const ready=d.ready&&!d.error;
  const pct=progress.next?Math.min(100,Math.round(progress.stars/progress.next.stars*100)):100;
  function equip(world:WorldId){
    if(!ready||!loaded||!progress.worlds.some(w=>w.id===world))return;
    void local.run(()=>savePreference({...prefs,world}));
  }
  function sendFeedback(){
    if(sendLock.current||!details.trim())return;
    sendLock.current=true;
    try{
      const role=bm.relationship?.role;
      if(!role||bm.session?.user.id!==uid||bm.relationship?.relationship_id!==rid)throw Error("Sign in to your private space again.");
      submitBug({rid,uid,role,title:"Brazenverse beta feedback",details:"Rating: "+rating+"\n"+details.trim(),severity:"annoying",where:{path:R.brazenverse,breadcrumb:"Lair › Brazenverse"},photo:null,diagnostics:null,feature:true});
      setDetails("");setFeedback(false);setSent(true);
    }catch(e){setLocalError(e instanceof Error?e.message:"Feedback could not be queued.");}
    finally{sendLock.current=false;}
  }
  return <Page>
    <Heading eyebrow="✦ EXPERIMENTAL WORLD · IN TESTING" title="Brazenverse" subtitle="A little universe built from the things you share."/>
    <Card glow>
      <View className="items-center gap-2">
        <View className="h-24 w-24 rounded-full border border-tertiary/50 bg-background/60 items-center justify-center">
          <LucideIcon name="Orbit" className="h-14 w-14 text-tertiary"/>
        </View>
        <Eyebrow>YOUR SHARED CONSTELLATION</Eyebrow>
        {ready?<><Figure value={progress.stars} size={42} className="text-foreground"/><Text className="text-h6">Stars · Explorer level {progress.level}</Text>
          <View className="w-full h-2 rounded-full bg-background overflow-hidden"><View className="h-2 rounded-full bg-tertiary" style={{width:`${pct}%` as `${number}%`}}/></View>
          <Hint>{progress.next?progress.next.stars+" stars unlock "+progress.next.title:"All beta worlds discovered!"}</Hint></>:<Hint>Loading your constellation…</Hint>}
        <Hint>One star per existing love note from either partner. No spending, penalties, streak loss or changes to your points.</Hint>
      </View>
      <Action secondary icon="MessageCircle" label="Tell us what you think" onPress={()=>setFeedback(true)}/>
      {sent&&<Hint>Feedback queued in the shared Bug log. Check the log to see its delivery status.</Hint>}
    </Card>
    <Choice label="Explore" choices={["Galaxy","Adventure","Collection"]} value={tab} onChange={setTab}/>
    {!ready?<Loading error={d.error} onRetry={d.retry}/>:tab==="Galaxy"?<>
      <WidgetDeck id="verse-galaxy" title="Galaxy" widgets={WORLDS.map(world=>{
          const unlocked=progress.stars>=world.stars;
          return {id:world.id,title:world.title,halfSafe:true,content:<Card>
              <View className="flex-row items-center gap-3">
                <View className={"h-14 w-14 rounded-full items-center justify-center border "+(unlocked?"bg-secondary border-tertiary/40":"bg-muted border-border")}>
                  <LucideIcon name={unlocked?world.icon:"Lock"} className={"h-7 w-7 "+(unlocked?"text-tertiary":"text-muted-foreground")}/>
                </View>
                <View className="flex-1 gap-1"><Eyebrow>{unlocked?"DISCOVERED":"UNDISCOVERED · "+world.stars+" STARS"}</Eyebrow><Text className="text-h4">{world.title}</Text><Hint>{world.subtitle}</Hint></View>
              </View>
              {unlocked&&<Hint>Collected: {world.keepsake} · {world.companion}</Hint>}
            </Card>};
        })}/>
      <Action secondary label="Visit love notes" icon="Heart" onPress={()=>router.push(R.notes)}/>
    </>:tab==="Adventure"?<>
      <Card glow>
        <Eyebrow>DAILY EXPEDITION</Eyebrow><Text className="text-h3">{quest.title}</Text><Text className="text-body leading-6">{quest.text}</Text>
        <Hint>Optional, no deadlines or points. You can skip, change or choose your own activity.</Hint>
        <Action icon="Dices" label="Draw another adventure" onPress={()=>setOffset(i=>(i+1)%QUESTS.length)}/>
        <Action secondary icon="Check" label={prefs.exploredDay===day?"Explored on this device":"Mark explored on this device"} disabled={!loaded||local.busy||prefs.exploredDay===day} onPress={()=>void local.run(()=>savePreference({...prefs,exploredDay:day}))}/>
        <Hint>This checkmark is personal and cosmetic. It is not proof your partner participated.</Hint>
      </Card>
      <Action secondary icon="CalendarHeart" label="Explore date night" onPress={()=>router.push(R.dateNight)}/>
    </>:<>
      <WidgetDeck id="verse-collection" title="Collection" widgets={[
        {id:"achievements",title:"Achievements",content:<Section title="Achievements"><Card><Text className="text-h5">First light {progress.stars>0?"✦":"· Locked"}</Text><Hint>One love note in your shared space.</Hint>
          <Text className="text-h5">Two voices {progress.mutual?"✦":"· Locked"}</Text><Hint>A note from each partner.</Hint>
          <Text className="text-h5">Star collector {progress.stars>=12?"✦":"· Locked"}</Text><Hint>Twelve stars in the shared galaxy.</Hint></Card>
      </Section>},
      {id:"sanctuary",title:"Companion sanctuary",content:<Section title="Companion sanctuary">
        <Card glow><Eyebrow>YOUR COMPANION · THIS DEVICE</Eyebrow><View className="items-center gap-2"><LucideIcon name={chosen.icon} className="h-12 w-12 text-tertiary"/><Text className="text-h3">{chosen.companion}</Text><Hint>{chosen.keepsake}</Hint></View>
          <Hint>These are cosmetic beta companions. Your existing pet and tokens stay separate.</Hint>
          {!!pet.pet?.pet?.name&&pet.ready&&!pet.error&&<Hint>Your existing pet: {pet.pet.pet.name}</Hint>}
        </Card>
        {progress.worlds.map(w=><Pressable key={w.id} accessibilityRole="button" accessibilityState={{selected:chosen.id===w.id,disabled:!loaded||local.busy}} disabled={!loaded||local.busy} onPress={()=>equip(w.id)} className="rounded-2xl border border-border bg-card p-4 flex-row items-center gap-3">
          <LucideIcon name={w.icon} className="h-6 w-6 text-tertiary"/><View className="flex-1"><Text className="text-h6">{w.companion}</Text><Hint>{w.keepsake}</Hint></View><Text className="text-caption">{chosen.id===w.id?"Equipped":"Equip"}</Text>
        </Pressable>)}
      </Section>}
      ]}/>
    </>}
    <ErrorBox message={localError||local.error}/>
    <Sheet open={feedback} onClose={()=>setFeedback(false)} title="Help shape Brazenverse" eyebrow="BETA FEEDBACK">
      <Hint>What made you smile? What should we change? Your feedback goes to the shared Bug log as a feature request. No diagnostics or photos are attached.</Hint>
      <Choice label="How does it feel?" choices={["Love it","Promising","Needs work"]} value={rating} onChange={setRating}/>
      <Field label="What did you enjoy or want improved?" value={details} onChange={setDetails} multiline maxLength={1200}/>
      <Action icon="Send" label="Submit feedback" disabled={!details.trim()} onPress={sendFeedback}/>
      <SmallButton icon="List" label="Open feedback log" onPress={()=>{setFeedback(false);router.push(R.bugs);}}/>
    </Sheet>
  </Page>;
}
