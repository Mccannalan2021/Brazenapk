-- Brazen development catalogue additions only.
-- Apply only to an isolated development database, never to the production project.
insert into public.bm_library_entries
  (seed_key, relationship_id, section, category, name, description, intensity, for_whom,
   time_needed, gear, steps, safety, softer, harder, suggested_points, suggested_repeat)
values
('idea:p-user-quiet-hours',
 null, 'penance_ideas', 'Loss of privileges', 'A quiet soundtrack day',
 'A self-chosen break from music, podcasts, radio and background playlists for one agreed 24-hour window. Start at the next local midnight and finish at the following midnight, only when both partners have agreed to the exact window.',
 1, 'her', '24 hours',
 array[]::text[],
 array[
   'Agree the start date and local time together before the window begins.',
   'At the next local 12:00 AM, pause personal music and background audio.',
   'At the following local 12:00 AM, the challenge ends automatically by agreement.'
 ]::text[],
 'This is a voluntary media challenge, not sensory deprivation. Keep phone calls, alarms, navigation, work audio, accessibility tools and emergency alerts available. Either partner can end or shorten the challenge without penalty.',
 'Try two hours without background music.',
 'Choose a full day, then write a short reflection about what felt different.',
 null, null),

('idea:p-user-floor-reset',
 null, 'penance_ideas', 'Chores & service', 'Mop and refresh the floors',
 'Give the agreed floors a proper clean, including edges and corners, using a suitable floor cleaner.',
 2, 'her', '30–45 min',
 array['Mop', 'Bucket', 'Suitable floor cleaner', 'Cleaning cloths'],
 array[
   'Clear loose items and sweep or vacuum first.',
   'Check the cleaner is suitable for the floor and follow its label.',
   'Mop the main area, then work carefully along edges and corners.',
   'Let the floor dry fully before putting furniture back.'
 ]::text[],
 'Use non-slip footwear and ventilate the room. Never mix cleaning products. Take breaks and stop if dizzy, short of breath or in pain.',
 'Clean one room or a smaller agreed area.',
 'Include the hallway and finish with a quick tidy of the cleaning supplies.',
 null, null),

('idea:p-user-closet-reset',
 null, 'penance_ideas', 'Chores & service', 'A spotless closet reset',
 'Clean and organise the husband’s closet with his permission, leaving it tidy and easy to use.',
 2, 'her', '45–60 min',
 array['Laundry basket', 'Microfibre cloth', 'Vacuum'],
 array[
   'Agree which shelves, drawers and belongings are included.',
   'Remove items carefully and group them for hanging, folding or laundry.',
   'Dust shelves, wipe surfaces and vacuum the floor.',
   'Return everything neatly; set aside uncertain items rather than discarding them.'
 ]::text[],
 'Respect privacy and ask before moving, opening or discarding personal items. Do not lift heavy storage alone.',
 'Tidy one section or half the closet.',
 'Finish the full closet and fold or hang the agreed laundry too.',
 null, null),

('idea:p-user-three-chapters',
 null, 'penance_ideas', 'Skills & learning', 'Three chapters, one sitting',
 'A gentle reading challenge: choose a book and read three chapters in one sitting as a way to build a reading habit.',
 1, 'her', '30–90 min',
 array['Book or e-reader'],
 array[
   'Choose a book that is genuinely interesting, not just difficult.',
   'Settle somewhere comfortable and read three chapters.',
   'Take a brief stretch or water break if needed, then continue.',
   'Afterwards, note one thing you liked, disliked or found interesting.'
 ]::text[],
 'This is practice, not a test of worth or obedience. Large print or an audiobook is fine. Stop if you develop eye strain, headache or discomfort; repeat only if it is still useful to you.',
 'Read one chapter or listen to 15 minutes.',
 'Read three chapters and write a short note about the story.',
 null, null),

('idea:p-user-devotion-scene',
 null, 'penance_ideas', 'Reflection & apology', 'A theatrical devotion scene',
 'A short, mutually agreed roleplay scene built around a chosen title, a sincere speech and a little theatrical finesse.',
 2, 'her', '5–10 min',
 array['Cushion or chair', 'Optional written script'],
 array[
   'Agree the words, tone and boundaries before beginning.',
   'Choose a comfortable kneeling position on a cushion, or use a seated alternative.',
   'Deliver the agreed lines slowly and sincerely, then pause for a check-in.',
   'Close with affection and a clear return to ordinary conversation.'
 ]::text[],
 'Keep it entirely consensual and easy to stop. No spoon or household object is used for spanking. Laughter is not a failure; pause, reset the tone or end the scene. Do not continue through knee pain or emotional discomfort.',
 'Give the speech seated, or keep it to one minute.',
 'Add a short handwritten devotion note and a warm closing ritual.',
 null, null),

('idea:p-user-youtube-pause',
 null, 'penance_ideas', 'Loss of privileges', 'A YouTube pause',
 'A voluntary break from YouTube across devices and accounts. Agree the window in advance: begin at the next local 12:00 AM and end at 12:00 PM on the following calendar day.',
 1, 'her', 'Agreed window · up to 36 hours',
 array[]::text[],
 array[
   'Confirm the start date and end date together so the window is unambiguous.',
   'At the agreed start time, choose not to open YouTube.',
   'At the agreed end time, the challenge is finished; no catch-up or extra time is owed.'
 ]::text[],
 'Do not install blockers, take devices, monitor browsing or restrict other communication. Keep emergency, work, learning and accessibility resources available. Either partner can call it off.',
 'Try a 2-hour or 6-hour YouTube break.',
 'Keep the agreed window and use the freed time for a chosen book, hobby or shared activity.',
 null, null),

('idea:p-user-bathroom-reset',
 null, 'penance_ideas', 'Chores & service', 'Bathroom deep clean',
 'Clean the toilet, bathtub and agreed bathroom surfaces, then finish the floor with a proper scrub.',
 2, 'her', '30–45 min',
 array['Cleaning gloves', 'Bathroom cleaner', 'Toilet brush', 'Long-handled floor brush', 'Cloths'],
 array[
   'Open a window or turn on the extractor fan and read each product label.',
   'Put on cleaning gloves and clean the bathtub and surrounding surfaces.',
   'Clean the toilet with a dedicated toilet brush and suitable cleaner.',
   'Scrub the floor with a long-handled brush, rinse if the product label requires it, and let surfaces dry.'
 ]::text[],
 'Gloves are required for chemical cleaning; do not scrub with bare hands. Never mix bleach with ammonia, acids or other cleaners. Keep products away from children and pets, and stop if irritation, dizziness or breathing symptoms occur.',
 'Clean one fixture or one section of the bathroom.',
 'Complete the toilet, bathtub, sink, mirrors and floor in one session, with breaks.',
 null, null),

('idea:p-user-offline-shift',
 null, 'penance_ideas', 'Loss of privileges', 'An entertainment-free work shift',
 'A self-chosen focus challenge for one agreed work shift: skip optional scrolling, streaming and entertainment apps while keeping the phone fully usable.',
 1, 'her', 'One agreed work shift',
 array[]::text[],
 array[
   'Agree which entertainment apps are included and when the shift begins and ends.',
   'Leave mobile data, Wi-Fi, calls and notifications enabled.',
   'Use the phone freely for work, family, maps, accessibility, safety and emergencies.',
   'At the end of the shift, check in and decide whether the challenge was helpful.'
 ]::text[],
 'Never switch off or block connectivity, calls, messaging, emergency functions or work tools. No partner-held phone, device lockout, monitoring or penalty for ending the challenge.',
 'Try a 30-minute focus block.',
 'Keep entertainment apps closed for the full shift and plan a pleasant shared activity afterwards.',
 null, null)
on conflict (seed_key) where seed_key is not null
do update set
  section = excluded.section,
  category = excluded.category,
  name = excluded.name,
  description = excluded.description,
  intensity = excluded.intensity,
  for_whom = excluded.for_whom,
  time_needed = excluded.time_needed,
  gear = excluded.gear,
  steps = excluded.steps,
  safety = excluded.safety,
  softer = excluded.softer,
  harder = excluded.harder,
  suggested_points = excluded.suggested_points,
  suggested_repeat = excluded.suggested_repeat,
  updated_at = now();
