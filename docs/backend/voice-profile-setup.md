# Voice setup and deployment

This feature uses ElevenLabs Instant Voice Cloning (IVC). Each partner creates and controls only their own voice profile from their own recording.

## Before the app can use it

1. Confirm the intended Brazen development Supabase project. Do not apply the migration to a different linked project.
2. Apply `supabase/migrations/20261205000100_couple_experience.sql`.
3. Deploy these Supabase Edge Functions:
   - `create-voice-profile`
   - `delete-voice-profile`
   - `partner-greeting`
4. Set the Edge Function secret `ELEVENLABS_API_KEY`. Never put this key in Expo app configuration, GitHub source, or a client-side environment variable.
5. Build the Expo app after the migration and Edge Functions are deployed.

Supabase Edge Functions must have JWT verification enabled. The functions also validate the authenticated user and ensure a sample path belongs to the signed-in voice owner.

## Voice sample guidance

- Use a clean 1–2 minute recording in a quiet room.
- Speak naturally, at a steady volume, with no music, background noise, or other speakers.
- MP3 at 192 kbps or higher is recommended.
- ElevenLabs documents a minimum of 5 seconds per file and at least 10 seconds total for IVC.
- The person whose voice is recorded must upload it from their own linked account and explicitly approve cloning in the app.
- If ElevenLabs requires voice verification, the profile remains inactive until the provider verification is complete.

## Greetings

When a user has enabled app-open greetings, the app asks the server to generate a short greeting in the other partner's approved voice:
- Wife's app: husband's voice says “Hello, wife.”
- Husband's app: wife's voice says “Hello, husband.”

Generated audio is stored in a private bucket and delivered through a short-lived signed URL. Turning off the greeting stops future generation. The voice owner can delete their profile and uploaded samples from the app.

## Privacy

- Voice samples and generated greetings use private Supabase Storage buckets.
- The ElevenLabs API key is used only by server-side Edge Functions.
- Voice profile IDs are stored in the voice owner's private preference row.
- A voice profile is never activated based on a partner uploading somebody else's sample.
