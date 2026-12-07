-- Rebuild Part B Phase 8, batch 4 (content): the 100 built-in positions get a time guide, how-to steps, and a softer and a
-- harder variant in the library (bm_library_entries; the Circle's bm_positions has no such columns, and the batch 1 trigger
-- never overwrites them). Positions are matched by rank, which is the same in every environment; their ids are not.
--   - Safety notes made stronger for four positions, in bm_positions itself so the Circle shows them too (text only, no
--     change to any act): breathing for the prone hogtie and both face-sitting positions, depth control for head over the
--     edge. The old notes are quoted above each update for rollback.
--   - Three positions wait for the owner's decision (Gagged Doggy, Collar & Leash Doggy, Leashed Oral: a ball gag and tugs
--     on a collar, against the library's rule). Their new steps and variants add nothing to the gag or the tugging.
--   - Content only: no couple's data is touched, so no snapshot is taken.
-- Rollback (new migration): set time_needed, steps, softer and harder back to '' / '{}' for the built-in positions'
-- library copies, and restore the four quoted safety notes.

update public.bm_library_entries e set time_needed = v.time_needed, steps = v.steps, softer = v.softer, harder = v.harder,
  updated_at = now()
from public.bm_positions p, (values
  (1, $c$20–40 min$c$, array[$c$Fit the under-bed straps before you start, one at each corner.$c$, $c$Cuff wrists and ankles one at a time, with two fingers of space.$c$, $c$Take your time with hands, mouth and body.$c$, $c$Release one limb at a time and hold them.$c$]::text[], $c$Wrists only, legs free.$c$, $c$Add a blindfold and a vibrator, and make them wait.$c$),
  (2, $c$15–30 min$c$, array[$c$Cuff or strap their wrists to the headboard with some slack.$c$, $c$Check the shoulders aren't locked straight.$c$, $c$Missionary, at the top's pace.$c$, $c$Release and rub their wrists.$c$]::text[], $c$They hold the headboard themselves.$c$, $c$Add a blindfold and a rule of silence.$c$),
  (3, $c$20–30 min$c$, array[$c$Bind each ankle to its own thigh with soft rope or frog-tie cuffs.$c$, $c$Check that knees and hips are comfortable.$c$, $c$Lay them back for missionary, or kneeling for rear entry.$c$, $c$Untie slowly and stretch their legs out.$c$]::text[], $c$One leg tied, the other free.$c$, $c$Add wrist cuffs clipped to the ankle ties.$c$),
  (4, $c$15–30 min$c$, array[$c$Cuff their wrists behind the back, with a pillow under the chest.$c$, $c$Turn the head to the side.$c$, $c$Hold the hips or the cuffs to guide.$c$, $c$Release, then let the shoulders rest.$c$]::text[], $c$Hands clasped behind the back, no cuffs.$c$, $c$Hold the cuffs and set every rhythm.$c$),
  (5, $c$15–30 min$c$, array[$c$Start with the bar at its shortest setting.$c$, $c$Cuff the ankles to the bar.$c$, $c$Rest the bar on your shoulders or push it forward.$c$, $c$Take it off and stretch the legs gently.$c$]::text[], $c$Hold their ankles apart with your hands instead.$c$, $c$Add wrist cuffs clipped to the bar.$c$),
  (6, $c$20–40 min$c$, array[$c$Pillow under the hips, face turned to the side and clear.$c$, $c$Tie wrists and ankles out wide.$c$, $c$Tease the back and thighs before anything else.$c$, $c$Release one limb at a time.$c$]::text[], $c$Wrists only.$c$, $c$Wax or a flogger before rear entry.$c$),
  (7, $c$15–30 min$c$, array[$c$A sturdy armless chair on a rug.$c$, $c$Wrists behind the chair back and ankles to the legs, loosely.$c$, $c$Kneel for oral, or straddle their lap.$c$, $c$Untie slowly and stay close.$c$]::text[], $c$Hands held in their lap with a scarf.$c$, $c$Add a blindfold so they only hear what's coming.$c$),
  (8, $c$10–20 min$c$, array[$c$Cuff the rider's wrists behind their back.$c$, $c$The partner below holds their hips to steady and guide them.$c$, $c$Set the pace from below.$c$, $c$Uncuff and let them lie down.$c$]::text[], $c$Hands clasped behind the back, no cuffs.$c$, $c$The rider may not come until told.$c$),
  (9, $c$15–25 min$c$, array[$c$Close and lock the door, then fit the over-door cuffs.$c$, $c$Wrists up, facing the door, feet apart.$c$, $c$Tease, spank, or take them from behind.$c$, $c$Release as soon as their knees tire.$c$]::text[], $c$Hands flat on the door, no cuffs.$c$, $c$Blindfolded, with impact before sex.$c$),
  (10, $c$5–10 min$c$, array[$c$On the back, knees pulled to the chest.$c$, $c$Clip wrists to ankles with short straps.$c$, $c$Keep it short and watch that breathing stays easy.$c$, $c$Release at the first sign of cramp.$c$]::text[], $c$Knees held to the chest by their own hands.$c$, $c$A vibrator the top controls, still kept short.$c$),
  (11, $c$20–40 min$c$, array[$c$Learn the box tie from a trusted rope guide first.$c$, $c$Kneeling on a cushion, tie the chest harness and the forearms behind.$c$, $c$Check the hands for numbness every few minutes.$c$, $c$Untie slowly and rub the arms.$c$]::text[], $c$Forearms held behind the back by the top's hand.$c$, $c$A longer scene with oral and rear entry, with regular checks.$c$),
  (12, $c$5–10 min$c$, array[$c$Face down, with cuffs on wrists and ankles.$c$, $c$Clip them together loosely behind the back.$c$, $c$Stay right beside them and keep it short.$c$, $c$Unclip and roll them onto their side.$c$]::text[], $c$Wrists cuffed behind only.$c$, $c$Tease them while tied, still within a few minutes.$c$),
  (13, $c$10–20 min$c$, array[$c$Fit the collar with two fingers of space.$c$, $c$On all fours, the top holding the leash from behind.$c$, $c$Talk to them through it: praise, orders, their name.$c$]::text[], $c$Collar only, no leash.$c$, $c$A slow crawl to the bed first.$c$),
  (14, $c$10–20 min$c$, array[$c$The top sits; the bottom lies across their lap, well supported.$c$, $c$Rub and warm up before the first spank.$c$, $c$Light, even spanks on the lower curve of the buttocks.$c$, $c$Lotion and a cuddle afterwards.$c$]::text[], $c$Over clothes, light and playful.$c$, $c$Bare and counted, with a thank-you for each.$c$),
  (15, $c$10–20 min$c$, array[$c$Bent over the edge of the bed, feet planted.$c$, $c$Warm up with lighter strikes.$c$, $c$Build slowly, checking in.$c$, $c$Move into rear entry when you're both ready.$c$]::text[], $c$Playful swats only.$c$, $c$A paddle, then sex.$c$),
  (16, $c$10–20 min$c$, array[$c$Agree a strength scale, such as 1 to 5.$c$, $c$Doggy style with a steady rhythm.$c$, $c$Spanks land with the thrusts, on the fleshy buttocks.$c$, $c$Ask for a number now and then.$c$]::text[], $c$Light pats only.$c$, $c$Harder spanks, at the number they choose.$c$),
  (17, $c$15–20 min$c$, array[$c$Hips over the padded arm of the couch.$c$, $c$Warm up with your hand.$c$, $c$Start light with the paddle: it lands harder than a hand.$c$, $c$Lotion afterwards.$c$]::text[], $c$Hand only.$c$, $c$Counted strokes with the paddle.$c$),
  (18, $c$15–30 min$c$, array[$c$Palms on the wall, feet wide.$c$, $c$Practise your swing on a pillow first.$c$, $c$Aim for the upper back and buttocks.$c$, $c$Check skin and mood often.$c$]::text[], $c$Drag the flogger's tails over the skin without striking.$c$, $c$A longer, rhythmic flogging before sex.$c$),
  (19, $c$10–15 min$c$, array[$c$On the back, legs held up toward the chest.$c$, $c$The top holds the ankles, or the bottom holds behind the knees.$c$, $c$Spank the buttocks, lighter on the backs of the thighs.$c$, $c$Lower the legs slowly.$c$]::text[], $c$Light pats only.$c$, $c$Counted strokes, then sex in the same position.$c$),
  (20, $c$20–40 min$c$, array[$c$Cushion under the knees, chest over the ottoman.$c$, $c$Warm up slowly.$c$, $c$A long spanking scene, with breaks.$c$, $c$Change position if the knees ache.$c$]::text[], $c$Short and playful.$c$, $c$Add a paddle and counting.$c$),
  (21, $c$10 min$c$, array[$c$The rider sets the pace.$c$, $c$Open-hand slaps on the buttocks from below.$c$, $c$Ask: more or less?$c$]::text[], $c$Just a squeeze.$c$, $c$Spanks timed to each movement.$c$),
  (22, $c$10–15 min$c$, array[$c$Standing, hands laced on the head.$c$, $c$Teasing taps with the crop's tip on the thighs and buttocks.$c$, $c$Sharper stings only if they ask.$c$, $c$Hands down, and a hug at the end.$c$]::text[], $c$The crop only traces and points.$c$, $c$Counted stings for each time the hands move.$c$),
  (23, $c$10–20 min$c$, array[$c$Riding facing away.$c$, $c$The partner below spanks with both hands.$c$, $c$The rider stops moving to pause.$c$]::text[], $c$Gentle pats.$c$, $c$Spanks on command, with the rider counting.$c$),
  (24, $c$10–15 min$c$, array[$c$On all fours on the bed.$c$, $c$Each spank is counted aloud with a thank-you.$c$, $c$Pause if they go quiet.$c$, $c$Losing count starts again, at the top's call.$c$]::text[], $c$Ten soft spanks.$c$, $c$Twenty, with a paddle for the last five.$c$),
  (25, $c$20–40 min$c$, array[$c$Wrists tied high on a bedpost, standing.$c$, $c$Warm up with hands, then the flogger.$c$, $c$Check skin and mood often.$c$, $c$Release straight away for dizziness, then sit them down.$c$]::text[], $c$Hands on the bedpost, untied.$c$, $c$A full flogging scene, then sex against the post.$c$),
  (26, $c$10–20 min$c$, array[$c$Kneeling on a cushion, hands behind, eyes down.$c$, $c$Wait for permission.$c$, $c$Serve with the mouth when allowed.$c$, $c$Rise slowly when told.$c$]::text[], $c$Sitting back on the heels.$c$, $c$A longer wait, with the top teasing first.$c$),
  (27, $c$15–30 min$c$, array[$c$The Dom sits back in an armchair.$c$, $c$The sub kneels on a cushion between their legs.$c$, $c$Worship slowly, at the Dom's pace.$c$, $c$Swap to sitting if kneeling tires.$c$]::text[], $c$Kisses and touch only.$c$, $c$The Dom gives orders throughout.$c$),
  (28, $c$5–15 min$c$, array[$c$Agree a tap-out signal first.$c$, $c$The Dom straddles with their weight on their knees, holding the headboard.$c$, $c$Lift up often, and at once on a tap.$c$, $c$Lie together afterwards.$c$]::text[], $c$Hovering rather than sitting.$c$, $c$The Dom sets every rhythm, still lifting up often.$c$),
  (29, $c$10–20 min$c$, array[$c$Missionary.$c$, $c$The top holds the wrists down on the bed.$c$, $c$Let go at once on a tap.$c$]::text[], $c$Hands held, fingers laced.$c$, $c$Pinned the whole time, with words of ownership.$c$),
  (30, $c$10–20 min$c$, array[$c$The bottom lies flat, with a pillow under the hips.$c$, $c$The top lies along their back, on the elbows.$c$, $c$Slow, deep and close.$c$]::text[], $c$Spooning instead.$c$, $c$Wrists pinned too.$c$),
  (31, $c$10–20 min$c$, array[$c$Doggy style.$c$, $c$Gather the hair at the base, close to the scalp.$c$, $c$Pull back gently to arch their back.$c$]::text[], $c$A hand on the lower back instead.$c$, $c$The hair grip, with spanks.$c$),
  (32, $c$5–15 min$c$, array[$c$Face turned to the side against the wall.$c$, $c$Wrists held against the wall.$c$, $c$From behind, standing, watching their knees.$c$]::text[], $c$Facing each other, kissed against the wall.$c$, $c$Wrists held behind the back instead.$c$),
  (33, $c$5–10 min$c$, array[$c$The bottom lies back.$c$, $c$The top kneels astride, knees on the soft upper arms, weight on the knees.$c$, $c$Offer yourself for oral.$c$, $c$Move off at any sign of discomfort.$c$]::text[], $c$Kneel beside their shoulders instead.$c$, $c$A gentle hold on their hair too, close to the scalp.$c$),
  (34, $c$10–20 min$c$, array[$c$The sub rides.$c$, $c$They must ask to speed up and to come.$c$, $c$The Dom answers yes, no or not yet.$c$]::text[], $c$One rule: ask before coming.$c$, $c$Every change needs permission.$c$),
  (35, $c$10 min$c$, array[$c$Collar on, fitted loosely.$c$, $c$A slow crawl on a rug to the bed.$c$, $c$The Dom leads the way, never pulling.$c$, $c$Then the bed.$c$]::text[], $c$Walk to the bed hand in hand, collar on.$c$, $c$A pause to present at the foot of the bed.$c$),
  (36, $c$5–15 min$c$, array[$c$On all fours, displayed and still.$c$, $c$The Dom inspects and teases.$c$, $c$Moving earns the penalty you agreed.$c$]::text[], $c$A minute of stillness.$c$, $c$Blindfolded while presenting.$c$),
  (37, $c$10–20 min$c$, array[$c$Missionary.$c$, $c$Cup the jaw lightly to hold eye contact.$c$, $c$Never press on the throat.$c$]::text[], $c$A hand on the cheek.$c$, $c$They may not look away.$c$),
  (38, $c$15 min$c$, array[$c$After a shower.$c$, $c$The sub lies at the Dom's feet.$c$, $c$Hands and mouth, slowly.$c$]::text[], $c$A foot massage.$c$, $c$Nothing else is allowed until the worship is done.$c$),
  (39, $c$15–30 min$c$, array[$c$Blindfold on.$c$, $c$Say what's coming, at least at first.$c$, $c$Kisses and touches arrive as surprises.$c$]::text[], $c$Eyes closed instead.$c$, $c$Don't say what's coming.$c$),
  (40, $c$15–30 min$c$, array[$c$Blindfold on, spooned from behind.$c$, $c$Whisper and tease.$c$, $c$Slow and close.$c$]::text[], $c$No blindfold, lights off.$c$, $c$Add a vibrator.$c$),
  (41, $c$10–20 min$c$, array[$c$A towel down and the ice ready.$c$, $c$Trace an ice cube along the neck, chest and thighs.$c$, $c$Keep it moving, and warm each spot with your mouth.$c$, $c$Then the warmth of sex.$c$]::text[], $c$Cold fingers only.$c$, $c$Blindfolded.$c$),
  (42, $c$15–30 min$c$, array[$c$A towel down; low-temperature body candles only.$c$, $c$Test a drop on your own wrist.$c$, $c$Drip from about 30 cm onto the back and buttocks.$c$, $c$Peel or massage the wax off.$c$]::text[], $c$Warm massage oil instead.$c$, $c$Restrained, with a pattern only the top knows.$c$),
  (43, $c$15–30 min$c$, array[$c$Spread eagle, loosely tied.$c$, $c$Feather and fingertips everywhere.$c$, $c$Pause whenever they signal.$c$]::text[], $c$Untied.$c$, $c$No release until they beg.$c$),
  (44, $c$10–20 min$c$, array[$c$Agree a tap signal.$c$, $c$Blindfold and earplugs in.$c$, $c$Doggy style, checking in by touch.$c$]::text[], $c$Blindfold only.$c$, $c$Wrists cuffed too.$c$),
  (45, $c$10–15 min$c$, array[$c$Clamps at the loosest setting.$c$, $c$Ride, with gentle tugs on the chain.$c$, $c$Off within 15 minutes, slowly, one at a time.$c$]::text[], $c$Fingers instead of clamps.$c$, $c$A firmer setting, still within 15 minutes.$c$),
  (46, $c$15–30 min$c$, array[$c$The wand on low, between you.$c$, $c$Missionary.$c$, $c$The receiver can pull away at any time.$c$]::text[], $c$The wand over underwear first.$c$, $c$The wand strapped in place and turned up.$c$),
  (47, $c$10 min$c$, array[$c$Face down.$c$, $c$Slow, light raking down the back and thighs.$c$, $c$Then sex while the skin still tingles.$c$]::text[], $c$Fingertips only.$c$, $c$Firmer scratches, if agreed.$c$),
  (48, $c$10–15 min$c$, array[$c$A warm (not hot) drink and ice water ready.$c$, $c$Alternate a sip of each.$c$, $c$Slow oral in between.$c$]::text[], $c$Cold only.$c$, $c$Tied down while it happens.$c$),
  (49, $c$15–20 min$c$, array[$c$Sit face to face, legs wrapped around each other.$c$, $c$Both blindfolded.$c$, $c$Move slowly, guided by touch.$c$]::text[], $c$Eyes closed instead.$c$, $c$Five minutes of only kissing first.$c$),
  (50, $c$10–20 min$c$, array[$c$Agree the stop signal: dropping the held object, or two taps.$c$, $c$Test the signal before you start.$c$, $c$Check in by touch throughout.$c$]::text[], $c$A rule of silence instead of a gag.$c$, $c$Slow spanks too, keeping the dropped-object signal.$c$),
  (51, $c$15–30 min$c$, array[$c$Lying back at the edge of the bed, with a pillow under the hips.$c$, $c$Wrists tied overhead.$c$, $c$The top stands between their legs.$c$]::text[], $c$Hands held overhead, untied.$c$, $c$Ankles held up and apart too.$c$),
  (52, $c$10–20 min$c$, array[$c$Knees padded on the floor.$c$, $c$Draped over the ottoman, hips raised.$c$, $c$Rear entry, slow at first.$c$]::text[], $c$Over a pile of pillows on the bed.$c$, $c$Wrists held behind the back.$c$),
  (53, $c$5–15 min$c$, array[$c$Clear the counter.$c$, $c$Lift them onto the edge.$c$, $c$Hold their wrists behind their back while their ankles lock around you.$c$]::text[], $c$Just kissing on the counter.$c$, $c$Blindfolded.$c$),
  (54, $c$5–15 min$c$, array[$c$A towel over the stair edge.$c$, $c$Kneel on the stair, gripping the rail.$c$, $c$Slowly, from the step below.$c$]::text[], $c$Kissing on the stairs.$c$, $c$Their hands may not leave the rail.$c$),
  (55, $c$15–30 min$c$, array[$c$Check the weight rating and the fitting.$c$, $c$Seat them so their feet can reach the floor.$c$, $c$Stand and let the swing move.$c$]::text[], $c$Swing play without sex.$c$, $c$Blindfolded in the swing.$c$),
  (56, $c$15–30 min$c$, array[$c$Face down over the wedge.$c$, $c$Hips at the angle that feels best.$c$, $c$Slow, deep rear entry.$c$]::text[], $c$A firm pillow instead.$c$, $c$Wrists held.$c$),
  (57, $c$10–20 min$c$, array[$c$Clear the desk.$c$, $c$Bent over it, wrists pinned at the small of the back.$c$, $c$Watch for hard edges.$c$]::text[], $c$Hands flat on the desk.$c$, $c$An office roleplay first.$c$),
  (58, $c$15–30 min$c$, array[$c$Tie the partner into an armchair, loosely.$c$, $c$The Dom rides, keeping their balance.$c$, $c$Untie slowly.$c$]::text[], $c$Hands on the armrests, untied.$c$, $c$The bound partner may not come until told.$c$),
  (59, $c$10–20 min$c$, array[$c$Kneel up facing the headboard.$c$, $c$Grip it with both hands.$c$, $c$The rule is 'don't let go'.$c$]::text[], $c$Grip the pillow instead.$c$, $c$Letting go earns a spank.$c$),
  (60, $c$10 min$c$, array[$c$A non-slip mat down.$c$, $c$Hands flat on the tiles.$c$, $c$Slowly, under warm water.$c$]::text[], $c$Kissing in the shower.$c$, $c$The hands may not move.$c$),
  (61, $c$20–40 min$c$, array[$c$A padded bench and the straps ready.$c$, $c$Face down, wrists and ankles strapped so they release easily.$c$, $c$Tease, impact or rear entry.$c$, $c$Release and help them up slowly.$c$]::text[], $c$Lying on the bench, unstrapped.$c$, $c$A flogging first.$c$),
  (62, $c$10–20 min$c$, array[$c$A mirror secured in front.$c$, $c$Doggy style, facing it.$c$, $c$They're told to keep watching.$c$]::text[], $c$Clothed, watching kisses.$c$, $c$They describe what they see.$c$),
  (63, $c$10–15 min$c$, array[$c$Kneeling on a cushion, wrists cuffed behind.$c$, $c$Serve with the mouth.$c$, $c$The kneeling partner sets the depth, or taps.$c$]::text[], $c$Hands clasped behind, uncuffed.$c$, $c$Blindfolded too.$c$),
  (64, $c$15–30 min$c$, array[$c$The partner underneath is tied in spread eagle.$c$, $c$The top keeps their weight off the bound partner's chest.$c$, $c$Tease without stopping.$c$]::text[], $c$An untied 69.$c$, $c$No release for the bound partner until told.$c$),
  (65, $c$20–40 min$c$, array[$c$The receiver is tied in spread eagle.$c$, $c$Slow worship with the mouth.$c$, $c$Edge them, or not, as agreed.$c$]::text[], $c$Untied, hands on the headboard.$c$, $c$Edging until they beg.$c$),
  (66, $c$5–10 min$c$, array[$c$On the back, head tipped gently over the edge of the bed.$c$, $c$Agree the tap signal, and keep to short intervals.$c$, $c$The receiving partner sets the depth with their hands on the standing partner's thighs.$c$, $c$Sit up slowly afterwards.$c$]::text[], $c$Head on the bed, not over the edge.$c$, $c$Add a blindfold, keeping the tap signal and short intervals.$c$),
  (67, $c$5–15 min$c$, array[$c$Kneel on a cushion before the standing Dom.$c$, $c$Hands behind the back.$c$, $c$Oral on command.$c$]::text[], $c$Hands allowed.$c$, $c$Commands for every change of pace.$c$),
  (68, $c$5–15 min$c$, array[$c$Agree a tap-out signal.$c$, $c$Seated facing the feet, with the weight on the knees.$c$, $c$Lift up often, and at once on a tap.$c$]::text[], $c$Hovering rather than sitting.$c$, $c$Hands free to tease them too.$c$),
  (69, $c$10–15 min$c$, array[$c$Collar fitted loosely, a cushion for the knees.$c$, $c$Kneeling oral, with the leash in the Dom's hand.$c$, $c$The kneeling partner keeps a tap signal ready.$c$]::text[], $c$Collar only, no leash.$c$, $c$Hands clasped behind the back.$c$),
  (70, $c$10–20 min$c$, array[$c$Hands behind the back.$c$, $c$Please with the mouth only.$c$, $c$Using hands means starting over.$c$]::text[], $c$Hands allowed on the thighs only.$c$, $c$Hands tied with a scarf.$c$),
  (71, $c$15–30 min$c$, array[$c$The Dom sits on the edge of the couch.$c$, $c$Legs over the kneeling sub's shoulders.$c$, $c$A cushion for the knees.$c$]::text[], $c$Kisses only.$c$, $c$Until the Dom says stop.$c$),
  (72, $c$10–20 min$c$, array[$c$Agree that two taps on the bed means release.$c$, $c$Hold their thighs open and down.$c$, $c$Keep going however much they squirm.$c$]::text[], $c$Hands resting on the thighs.$c$, $c$Add edging.$c$),
  (73, $c$10–15 min$c$, array[$c$The Dom lies or stands still.$c$, $c$Kisses and touches on every inch, slowly.$c$, $c$Only then anything else.$c$]::text[], $c$Five minutes.$c$, $c$Every inch, twice.$c$),
  (74, $c$20–40 min$c$, array[$c$Stack pillows behind the receiver.$c$, $c$The giver lies between their legs.$c$, $c$Take your time.$c$]::text[], $c$Kisses first.$c$, $c$Edging, on the receiver's word.$c$),
  (75, $c$10–20 min$c$, array[$c$Clear the space and agree the tap-out.$c$, $c$Wrestle for control, with no joint locks.$c$, $c$The winner pins the loser and takes them.$c$]::text[], $c$Tickle-wrestling.$c$, $c$Best of three.$c$),
  (76, $c$10–20 min$c$, array[$c$Pinned flat on the stomach.$c$, $c$Kisses and gentle bites on the shoulders and the back of the neck.$c$, $c$No marks unless agreed.$c$]::text[], $c$Kisses only.$c$, $c$Marks where you agreed.$c$),
  (77, $c$10–20 min$c$, array[$c$Agree how rough.$c$, $c$A hard grip on the hips.$c$, $c$Check in between rounds.$c$]::text[], $c$Slow doggy style.$c$, $c$A hair grip and spanks too.$c$),
  (78, $c$5–10 min$c$, array[$c$Shut the door.$c$, $c$Lift with your legs while theirs wrap around you.$c$, $c$Let the door take the weight.$c$]::text[], $c$Kissing against the door.$c$, $c$Wrists held above the head.$c$),
  (79, $c$5 min$c$, array[$c$Their back against the wall.$c$, $c$Legs locked around your waist.$c$, $c$Let the wall take the weight.$c$]::text[], $c$Sit them on a counter instead.$c$, $c$Carry them to the bed.$c$),
  (80, $c$10–15 min$c$, array[$c$On the back, knees toward the shoulders.$c$, $c$Ease in slowly.$c$, $c$Stop if the hamstrings or hips protest.$c$]::text[], $c$Legs on the shoulders instead.$c$, $c$Hold the fold for longer.$c$),
  (81, $c$5 min$c$, array[$c$A pillow under the shoulders.$c$, $c$Hips up over the shoulders, with no weight on the neck.$c$, $c$Short and careful.$c$]::text[], $c$The deep fold instead.$c$, $c$Add a vibrator, still keeping it short.$c$),
  (82, $c$10–20 min$c$, array[$c$Riding facing away.$c$, $c$Grip the hair close to the scalp.$c$, $c$Pull back gently to arch their back.$c$]::text[], $c$Hands on the hips.$c$, $c$Spanks too.$c$),
  (83, $c$10–20 min$c$, array[$c$On the back, legs folded up.$c$, $c$The top's weight on their arms and knees.$c$, $c$Make sure they can breathe easily.$c$]::text[], $c$Legs around the waist.$c$, $c$Wrists held too.$c$),
  (84, $c$an evening$c$, array[$c$Plan the when and how in advance.$c$, $c$The safeword works the whole time.$c$, $c$Play at resistance, within the plan.$c$, $c$Aftercare.$c$]::text[], $c$A playful chase.$c$, $c$Not knowing which evening, within the week you agreed.$c$),
  (85, $c$15–30 min$c$, array[$c$Spooning.$c$, $c$The partner behind holds both wrists in one hand.$c$, $c$Release on request.$c$]::text[], $c$A hand on the hip.$c$, $c$Whispered orders.$c$),
  (86, $c$10–20 min$c$, array[$c$Doggy style.$c$, $c$A steady hand resting on the back of the neck, or between the shoulder blades.$c$, $c$No squeezing, pressing or pulling.$c$]::text[], $c$A hand between the shoulder blades.$c$, $c$A hair grip close to the scalp too.$c$),
  (87, $c$15–30 min$c$, array[$c$Agree where marks are okay.$c$, $c$Missionary with bites and scratches.$c$, $c$Look after the marks afterwards.$c$]::text[], $c$Marks that fade within an hour.$c$, $c$Marks that last a few days, where agreed.$c$),
  (88, $c$20–40 min$c$, array[$c$Spread eagle, tied.$c$, $c$Bring them to the edge, then stop.$c$, $c$Repeat for the agreed number.$c$]::text[], $c$Three edges.$c$, $c$Release only if earned.$c$),
  (89, $c$15–30 min$c$, array[$c$Tied down with the wand strapped in place.$c$, $c$Agree the safeword, and keep water nearby.$c$, $c$Orgasm after orgasm, stopping at the safeword.$c$]::text[], $c$Two orgasms, then rest.$c$, $c$Until the safeword or the number they agreed.$c$),
  (90, $c$10–20 min$c$, array[$c$Agree the penalties.$c$, $c$The rider must not come.$c$, $c$Breaking the rule earns the penalty.$c$]::text[], $c$Five minutes.$c$, $c$Until the partner below comes first.$c$),
  (91, $c$5–10 min$c$, array[$c$Bring them to the edge.$c$, $c$Count down from ten.$c$, $c$Only at zero.$c$]::text[], $c$Count down from five.$c$, $c$Restart the count at will.$c$),
  (92, $c$15–30 min$c$, array[$c$Missionary.$c$, $c$Stop dead at the brink.$c$, $c$Start again when they've calmed down.$c$]::text[], $c$One stop.$c$, $c$Five stops.$c$),
  (93, $c$15–30 min$c$, array[$c$Bring them over the edge.$c$, $c$Stop all touch at the last second.$c$, $c$Plan extra aftercare.$c$]::text[], $c$Stop just before instead.$c$, $c$Ruined, then denied until tomorrow.$c$),
  (94, $c$5 min$c$, array[$c$Kneeling up, hands clasped.$c$, $c$Beg out loud.$c$, $c$Granted, or not yet.$c$]::text[], $c$One 'please'.$c$, $c$Begging with reasons.$c$),
  (95, $c$10–20 min$c$, array[$c$Tied to a chair, with the wrists checked.$c$, $c$The partner pleasures themselves just out of reach.$c$, $c$Untie when you're done.$c$]::text[], $c$Hands in their lap, untied.$c$, $c$They may not look away.$c$),
  (96, $c$an evening$c$, array[$c$Agree where and when.$c$, $c$Test the range.$c$, $c$Short pulses, discreetly.$c$]::text[], $c$At home only.$c$, $c$They must not react.$c$),
  (97, $c$10 min$c$, array[$c$Hands on the head.$c$, $c$Touched everywhere.$c$, $c$Moving them stops everything.$c$]::text[], $c$Hands on the pillow.$c$, $c$Blindfolded.$c$),
  (98, $c$10 min$c$, array[$c$Tie them loosely to a chair with silk scarves.$c$, $c$A slow, grinding lap dance.$c$, $c$Untie, then the bed.$c$]::text[], $c$Untied, hands on the chair.$c$, $c$No touching until the song ends.$c$),
  (99, $c$10–20 min$c$, array[$c$Decide whether the answer is ever 'no'.$c$, $c$Doggy style.$c$, $c$They ask 'may I?' and wait.$c$]::text[], $c$Yes is always the answer.$c$, $c$'Not yet' at least twice.$c$),
  (100, $c$15–30 min$c$, array[$c$Blanket, water and snacks ready.$c$, $c$Held close.$c$, $c$Soft words.$c$]::text[], $c$Five minutes.$c$, $c$An hour, until sleep.$c$)
) as v(rank, time_needed, steps, softer, harder)
where p.relationship_id is null and p.rank = v.rank and e.id = p.id and e.section = 'positions';

-- Was: Never pull tight or press on the chest. Stay right beside them and keep it short.
update public.bm_positions set safety = $c$Never pull tight or press on the chest. Stay right beside them, keep it short, and release at once if breathing gets laboured.$c$, updated_at = now()
where relationship_id is null and rank = 12 and name = $c$Wrists to Ankles Prone$c$;

-- Was: Agree on a tap-out signal, since speaking is hard. Lift up often.
update public.bm_positions set safety = $c$Keep your weight on your knees, never on their face, so they can always breathe. Agree a tap-out signal, since speaking is hard, and lift up often and at once on a tap.$c$, updated_at = now()
where relationship_id is null and rank = 28 and name = $c$Face Sitting$c$;

-- Was: Use short intervals and a clear tap signal. Avoid with neck problems and sit up slowly afterwards.
update public.bm_positions set safety = $c$Short intervals, and the receiving partner sets the depth with their hands on the standing partner's thighs; a tap means stop at once. Avoid with neck problems and sit up slowly afterwards.$c$, updated_at = now()
where relationship_id is null and rank = 66 and name = $c$Head Over the Edge$c$;

-- Was: Agree on a tap-out signal and lift up regularly.
update public.bm_positions set safety = $c$Keep your weight on your knees, never on their face, so they can always breathe. Agree a tap-out signal and lift up often, and at once on a tap.$c$, updated_at = now()
where relationship_id is null and rank = 68 and name = $c$Reverse Face Sitting$c$;

do $$ begin
  if (select count(*) from public.bm_library_entries e join public.bm_positions p on p.id = e.id
      where p.relationship_id is null and cardinality(e.steps) >= 3 and e.softer <> '' and e.harder <> '' and e.time_needed <> '') <> 100 then
    raise exception 'positions batch does not reconcile';
  end if;
  if (select count(*) from public.bm_positions where relationship_id is null and rank in (12, 28, 66, 68)
      and safety ~ '(never on their face|laboured|sets the depth)') <> 4
     or exists(select 1 from public.bm_library_entries e join public.bm_positions p on p.id = e.id where e.safety is distinct from p.safety) then
    raise exception 'position safety notes did not reach the library';
  end if;
end $$;
