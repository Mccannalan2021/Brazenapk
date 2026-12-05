# Voice setup and deployment

This feature uses ElevenLabs for fictional character voice design and owner-approved personal voice cloning. Each partner creates and controls only their own personal voice profile from their own recording.

## App backend status

The confirmed App backend is **BrazenMalice BE**. The database migrations `20261205212407`, `20261205214057`, `20261205214203`, and `20261205214259` have been applied and verified there. The GUI editor and FK-index migrations are also applied.

Verified:
- `bm_couple_preferences`, mutual position proposal and deadline lock tables exist.
- All seven position/deadline RPCs exist; anonymous execution is denied and authenticated execution is granted.
- `bm-voice-samples` and `bm-voice-greetings` are private storage buckets.
- Row-level security is enabled on the new preferences table. Authenticated clients have read-only table access; their settings updates go through the key-whitelisted `bm_couple_preferences_merge` RPC so voice profile IDs, approval state and saved voice IDs remain server-managed. The RPC merges JSON patches atomically, preventing Live Play settings saves from overwriting voice profile data.

Do not apply this migration to the separate `Brazen malice` project or another Supabase project.

## Before the app can use voice features

Deploy these Supabase Edge Functions to **BrazenMalice BE**:
- `create-voice-profile`
- `delete-voice-profile`
- `design-character-voice`
- `save-character-voice`
- `preview-character-voice`
- `partner-greeting`

Configure the Edge Function secret `ELEVENLABS_API_KEY`. Never put this key in Expo app configuration, GitHub source, or a client-side environment variable. Voice endpoints return a configuration error until the secret is present.

The functions require JWT verification and independently validate the authenticated user, active relationship membership, and voice ownership. The saved-character preview endpoint only previews a voice in the signed-in user's own library.

## Voice sample guidance

- Use a clean 1–2 minute recording in a quiet room.
- Speak naturally, at a steady volume, with no music, background noise, or other speakers.
- MP3 at 192 kbps or higher is recommended.
- ElevenLabs documents a minimum of 5 seconds per file and at least 10 seconds total for IVC.
- The person whose voice is recorded must upload it from their own linked account and explicitly approve cloning in the app.
- If ElevenLabs requires voice verification, the profile remains inactive until provider verification is complete.

## Greetings and character previews

When a user has enabled app-open greetings, the app asks the server to generate a short greeting in the other partner's approved voice:
- Wife's app: husband's voice says “Hello, wife.”
- Husband's app: wife's voice says “Hello, husband.”

Generated audio is stored in a private bucket and delivered through a short-lived signed URL. Voice Labs also stores generated character previews privately and provides short-lived playback links. The saved character library is private to the account that created it.

Turning off the greeting stops future generation. The voice owner can delete their personal voice profile and uploaded sample from the app.

## Privacy

- Voice samples, greetings and character previews use private Supabase Storage.
- The ElevenLabs API key is used only by server-side Edge Functions.
- Personal voice profile IDs are stored in the voice owner's private preference row.
- A voice profile is never activated based on a partner uploading somebody else's sample.
- Fictional character voices are stored in the creating partner's private settings, not in a shared editable library.
