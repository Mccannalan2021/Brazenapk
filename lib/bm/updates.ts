/**
 * What's new (Preferences → What's new). One entry per day that changed what either of you sees
 * or does, newest first, in plain words. Every change that affects the app experience adds a line
 * here in the same change, so it ships with the next Publish. Behind-the-scenes work (speed,
 * reliability) gets one plain line only when you'd notice it.
 */
export type Update = { date: string; items: string[] };

export const UPDATES: Update[] = [
  {
    date: "2026-12-17",
    items: [
      "When timers are available, either of you can tap Initiate on your own claimed reward. Miss the timer and you get a refund, then 24 hours to mark it done before full penance.",
      "In BDSM Library → Live Play Prompts, share prompts under your name, build a timed template and import a copy of either partner’s ideas. Private saves stay private.",
    ],
  },
  { date: "2026-12-15", items: ["His tasks now offer Points, Pet Tokens or no reward. Approval adds the selected amount to his own balance.", "Visit Our Little World from the Lair to play with your pet, try quick games and explore couple activities. Take turns together to unlock decorations and fill your shared scrapbook."] },
  {
    date: "2026-12-14",
    items: [
      "The Lair includes an optional husband check-in slider from 1 to 100, with increasingly stressed faces. He can share or clear his self-reported level; his wife can view or hide it.",
      "With switch statistics enabled, the shared calendar marks Free use and NO SEX days and shows the time recorded for each selected day, including overnight intervals. The calendar retains the latest 120 completed intervals.",
      "Optional switch statistics in the Lair show activation counts, current duration, total time and average duration for Free use and NO SEX. The wife can enable sharing or clear the counters without changing her switches.",
      "A matching NO SEX switch appears below Free use. Only the wife changes her status; both partners can see it. Turning it on clears Free use.",
      "While NO SEX is active, the husband can open the Gooner menu, and the wife can send an optional recommendation. Turning NO SEX off closes the menu and clears the recommendation.",
    ],
  },
  {
    date: "2026-12-13",
    items: [
      "When reviewing Not Completed, the task giver can choose to delete the entire recurring task and save it to the shared library. The recipient is notified; completed history and earned points stay intact.",
      "Inbox, Love notes, Photos, Our media and Profile gain customizable summary widgets and improved search or navigation tools. Essential actions stay visible.",
      "App Centre can compare two troubleshooting reports locally, flag timing regressions and show insufficient sample sizes without uploading your files.",
      "Keep up to 20 encrypted text drafts for existing notes and simple tasks. Review changed records before restoring, inspect drafts in Synchronization Centre, and explicitly resolve conflicted interface preferences.",
      "Optional Android spoken timer cues use installed on-device voices, without sending prompt text or using credits. Private prepared recordings require matching confirmation and can be explicitly exported for matching on another phone.",
      "Sentry Mode adds Android overnight phone protection, offline PIN disarm and optional paired alarms on a compatible new APK. Flashing light starts off unless enabled.",
      "Sentry recovery clears interrupted alarms with your PIN, checks both notification channels, retries motion sensor setup, and drops expired unsent partner alerts. Re-arm after the 12-hour overnight limit.",
      "Compose and keep a local love-note draft when private records are still loading, then send only after reconnecting. Existing-note edits still require their server records.",
      "Search active and completed Family Life plans and personal answers by title, category or details, within your existing authorized entries.",
      "Task, reward, Penance and love-note editors now detect conflicting saves from another device, keeping drafts open instead of silently overwriting newer records.",
      "Eco, Adaptive and Turbo preferences now persist on the device, with stale startup reads prevented from overriding a newer choice.",
      "Prepare individual saved-character narration recordings in Midnight Studio with explicit voice-provider consent; playback itself makes no paid requests.",
      "Arrange the Family overview widgets while navigation stays available. Adaptive mode now renders smaller feed and assignment batches on lower-memory phones.",
      "Shared audio seeks to the timer before starting, stops expired recordings, and stays paused until a reconnect confirms the timer is safe to resume.",
      "When the connection is unavailable, inbox read acknowledgements can be queued and synchronized after reconnecting on supported devices.",
      "Search completed and archived tasks, penance and rewards by title or feedback. Existing restore controls and linked item views stay intact.",
      "Synchronization Centre now searches and browses every saved offline summary, not just the first 40, and can save Penance summaries when that screen is loaded.",
      "A failed full refresh now retries the complete data check, web reconnects trigger recovery, and oversized alert photos are rejected before loading when their size is known.",
      "Optional widgets wait for your saved layout, and a widget that fails can be reloaded without closing the other sections. App Centre Health now ranks recorded slowdowns against investigation targets.",
      "Home opens each section as it loads. If one section fails, you can retry it while using the rest.",
      "Unread counts now include more than 500 items. Long lists keep their place when earlier items are removed during loading.",
      "Home and task lists do less work when you have a long review history. Reviews wait for the right task details before showing your choices.",
      "Marking a busy inbox as seen now takes fewer requests on supported servers.",
      "Saving your prompt library offline now keeps your saved Midnight Studio timeline intact.",
      "If your connection drops during sync, the app remembers which changes already went through.",
    ],
  },
  {
    date: "2026-12-07",
    items: [
      "Widget layouts now offer compact, half-width and full-width sizes, reordering, visibility and reset. Home, Accountability, Brazenverse, App centre, the partner overview and appearance preferences use the shared editor. Essential controls stay accessible; layouts are private to your account on this device.",
      "Brazenverse is now in testing for linked development accounts: explore a shared galaxy, discover worlds and achievements, equip cosmetic companions, draw optional daily adventures, and submit feedback. Existing points and pet progress are untouched.",
      "The first Home screen after an update now shows the complete recent release recap in a scrollable card, with a one-tap dismissal and full update history.",
      "Notification registration and sign-out cleanup now check the current account and cancel stale setup attempts. Firebase remote push still needs the new APK.",
      "After a confirmed network reconnect, the current account refreshes active screens immediately instead of waiting for the next poll. Sensitive writes are never automatically replayed.",
      "Journal history and feedback reuse a single parsed snapshot; late reads from previous relationship scopes are discarded, and conversation refreshes run together.",
      "App centre brings pending actions, private title search and measured device health together.",
      "Dashboard sections can use a compact, tap-to-expand layout in addition to moving and hiding.",
      "New notes, simple tasks and experiences can keep and restore draft text locally without sending it; review the other fields before saving.",
      "Editors and experience saves refresh only their relevant data; retrying the same new task, note or experience in its open form uses the same record ID. Optional photo retries reuse the same upload path and private image links are discarded on blur. Journal uploads show preparation/upload stages and allow retry or explicit save without the new photo.",
      "A dismissible What's new card appears on Home after an update, with the full release notes one tap away.",
      "Existing development APKs can receive compatible code updates again; Android remote push still requires the new Firebase-enabled APK.",
      "Guided experiences now include solo reflection, a clearer readiness check, and improved pause, resume and stop timing.",
      "In development, the wife can issue a voluntary penance request for her husband in Good Boy Duties or Penance. He can accept, decline, complete or withdraw, and she can acknowledge completion.",
      "The husband's task section is now called Good Boy Duties, with rewards still available in their own tab.",
      "Scott.AI chat and advice are temporarily paused on the development backend. Other features remain available.",
      "Android updates must now pass the full release checks on the exact source commit before publication.",
      "The next development APK includes its own Firebase registration for Android push notifications. Existing installations need the new native APK; an OTA cannot add Firebase.",
      "Phone notification setup now creates Android channels before asking permission, refreshes the inbox on incoming notifications, avoids replaying taps, and marks batches as seen faster.",
      "Family and personal details can recover unsynced drafts from encrypted native storage and optionally retry when the connection returns. Confirmed saves update the list without waiting for another full reload.",
      "Photo attachments use lighter previews and avoid unnecessary duplicate signed-link requests while keeping private photos out of disk caches.",
      "First loads no longer wait as long for live synchronization, short app switches avoid unnecessary full refreshes, and bug reports can include anonymous timing totals to help find slow loading.",
      "Home, Live chat and Scott.AI use less rendering work; private image requests are discarded when leaving a screen, and background checks pause when the app is not active.",
      "Screens reuse recently loaded data and avoid redrawing unchanged shared profiles or rebuilding unchanged history, reducing background work while keeping live updates.",
      "Deadline Lockdown can now be started manually by the Husband or automatically after an overdue task or unaccepted penance, when both partners have opted in.",
      "Deadline alarms now cover overdue tasks and penances with duplicate protection. The one-time unlock code and independent emergency safety exit remain available.",
      "Penance lockdown now reads the latest verdict from the current record system, so an accepted penance no longer stays incorrectly overdue.",
    ],
  },
  {
    date: "2026-12-04",
    items: [
      "Live now uses lighter background refreshes, appends only new chat events, and pauses fallback polling when the app is in the background.",
      "Arcade mode adds a game-like home board with progress, daily challenges, rewards, penance trials and shared-play shortcuts. Each partner can choose Arcade or Original independently; all data stays in the same shared space.",
      "Live now uses lighter background refreshes, so the session stays responsive without repeatedly reloading its catalogue and archive.",
      "Task scheduling now refreshes in the background only when needed, while your task lists continue to stay up to date.",
    ],
  },
  {
    date: "2026-12-11",
    items: [
      "Discover now ranks 10,000 real names from U.S. birth records covering 1976–2025.",
      "Baby names now suggests handpicked names familiar in English, including Diane, Claire, James and Henry.",
      "Baby names is easier to use on small screens. Try Diane and other classics, open a name’s history from its card, and tap Heart, Pass or Undo.",
      "Family planning uses the same menu for both partners. Contraception keeps the shared plan and today’s quick log. The 14-day rhythm card is gone.",
    ],
  },
  {
    date: "2026-12-02",
    items: [
      "Supabase now lets assistants begin connection setup; Scott.AI still asks you to approve each assistant for your own account.",
      "AI connections now shows the copyable server address and Supabase project ID together, and explains that approval opens automatically.",
      "AI connections now walks you through the setup and includes a ready-to-copy prompt, with clear feedback if copying or opening a guide fails.",
    ],
  },
  {
    date: "2026-12-01",
    items: [
      "AI connections now checks that Supabase allows new assistants to register before showing the server address.",
      "AI connections now points to Supabase’s setup instructions when secure sign-in needs to be switched on.",
      "Preferences now has AI connection guides and a place to review or disconnect approved assistants.",
      "The name duel now follows the same match on both phones. Either of you can pick the winner; the first tap locks that round, and your original name lists stay put.",
      "The baby-name duel is a proper little tournament now: head-to-head rounds, a progress bar and a ribbon-and-heart burst for the champion.",
      "Brazen Malice has its own game link under Us → Together, ready to open when you want to play together.",
      "Baby names are now reached through Family planning, so the Together list is simpler.",
    ],
  },
  {
    date: "2026-11-29",
    items: ["Choosing Baby names in Family Planning now opens the full-screen name picker game."],
  },
  {
    date: "2026-11-22",
    items: [
      "Baby names now has a private Discover shelf with over 20,000 girl and boy names, searchable by name and roots. Heart or pass ideas privately; only names you both heart appear in Our catalog.",
      "Baby names now has search and Girl/Boy filters for the swipe deck and your shared matches. Search names, origins or meanings; every swipe is still private until you both heart the same name.",
    ],
  },
  {
    date: "2026-11-05",
    items: [
      "Family planning is back in Us → Together, right where it was. Take a break stays too, as its own row just under it.",
      "When the app can’t reach its server (for example while it’s waking up), it now says so in plain words and keeps trying on its own, instead of sitting on a loading screen or showing a jumble of code.",
    ],
  },
  {
    date: "2026-11-03",
    items: [
      "Us → Together: Family planning is now Take a break. Tap it and Notify partner opens on “I need a little space” (change it or add your own words before you send), and the break is noted in the Diary for whoever tapped it — the Diary note switches on with the next backend update.",
    ],
  },
  {
    date: "2026-10-26",
    items: [
      "Initiate moved on Rewards: it’s now on each reward of yours in Pending Rewards (claimed and waiting to be enjoyed), and gone from rewards you haven’t claimed yet.",
      "Tasks and Good Girl demands with a deadline now expire at midnight on the day they’re due, and today’s show a live countdown (“5h 12m left”, down to the seconds in the last hour). Nothing is overdue before midnight anymore. Switch Deadline off and it never runs out.",
      "New: Initiate. Can’t find the words? Tap Initiate on any open task, Good Girl demand, penance or reward (or a reward you’ve claimed) and your partner instantly hears you’re about to do it now. They answer Yes or Not now right from their Inbox, and their answer shows on your card.",
      "New under Us → Together: Chat with a stranger. Each of you picks a nickname and you chat like you’ve never met. The first time you open it, a short note explains the game. Nothing leaves the chat: your partner’s Inbox only says a stranger messaged, never what was said. Long-press one of your own messages to delete it. Every message disappears at midnight.",
    ],
  },
  {
    date: "2026-10-25",
    items: [
      "The Inbox is just your inbox now: no Send button, no conversations, no extra headings and no overdue nagging under “Don’t forget”. Overdue things still show on Good Girl and Tasks.",
      "Notify partner (Lair → In the moment) is where you send updates, ask permission and read every conversation, with All, Waiting on me and Waiting on them. Its tile shows a number when one is waiting for you.",
    ],
  },
  {
    date: "2026-10-24",
    items: [
      "New in the Diary’s Entries, next to Questions: Permissions — every permission ask, newest first. Tap one for its whole story (the ask, the answer and note, the spot, the report back, photos and replies), and answer it right there if it’s still waiting. Each ask also shows what happened around it: the private updates (photos included) and live sessions from when it was sent until 12 hours after its last step.",
      "Focus moved to the Lair: both focus cards are gone from Good Girl and sit at the top of the Lair instead — his focus for her, and hers for him (she can set or change hers right there). Focus in In the moment works as before.",
      "Pick your AI: the chat now asks who you want to talk to — Scott or Isabel bot, the AI version of how she texts (short texts, lots of 😭; with him she flirts hard while joking her husband can never find out, with her she’s your bot twin). Switch any time from the top of the chat or in Preferences → Your AI. Each keeps its own chat. Isabel’s voice switches on with the next backend update; until then Scott answers for her.",
      "The Inbox is tidier: the Updates and Permission chips are gone from Conversations. Your updates and permission asks are all still there under All, Waiting on me and Waiting on them, and you still send them with Send.",
      "The Diary’s Entries filters now go in this order: Good Girl, Penance, Tasks, Rewards, Points — and each one reads its own whole history instead of only the newest few events, so Penance and Points finally fill up. Tasks is new and keeps little tasks apart from Good Girl demands; Points lists every points change.",
      "Two new Diary logs in Entries: Notify (every Notify either of you sent, with answers and replies — tap one to open it) and Questions (every question either of you asked, with the answers).",
      "When Scott’s action card can’t go through (for example, something the server keeps to your partner), the card now says why right under it instead of seeming to do nothing.",
      "Date night and Spontaneous positions now come from the BDSM library — all of its positions, with the ones you’ve both favourited coming up most often (then ones either of you favourited). Tap Choose in Spontaneous to browse them, favourites first.",
      "Date night has many more parts: choose what’s in tonight — position, scene, toy, foreplay, setting, outfits, dinner, drinks, dessert, music, movie, game, aftercare and a task each — then one spin for each.",
      "Spontaneous, in Date night: build a whole scene you want right now (where, position, scene, toy, what they wear, a note — spin or choose each) and send it. Your partner gets an alert and answers On my way, Give me 10 or Rain check, and you see their answer.",
      "Date night, a new game under Us → Together: spin each part of the night once — a position, a scene, something extra and a movie, all from what you both love — plus a task for each of you. You each get one veto to re-spin one part. When you both say I’m in, your tasks land on each other’s lists.",
      "Claim a reward and it asks right away how you want it — your partner sees your instructions the moment you send them. Already-pending rewards ask when you tap Mark it done.",
      "Redeem your rewards: a claimed reward now sits in Pending completion until you tap Redeem and tell your partner exactly how you want it — when, where, how. They get your instructions right away and see them on the reward; send new ones any time, and mark it done once you’ve had it. Scott can redeem for you too.",
      "Pillow talk, a new chat in the Circle: tap Pillow talk under the wheel (or Talk it over on any position) and talk your positions over together. Pick which position you mean above the box; tap a position’s name in the chat to open it.",
      "Post-sex recaps are gone from the Fantasy journal. The ones you already wrote aren’t deleted — they’re still in the Diary’s Raw entries.",
    ],
  },
];
