# Husband interface text editor

An account- and relationship-scoped, on-device wording editor. Use Edit mode → Edit text, choose visible text or search all source strings, save, restore a label, or restore all. Same original wording shares one override. Original and Arcade share overrides. Wife accounts receive defaults; edits do not sync to another device or Supabase.

Metro generates a catalog of static JSX copy and common label properties. Shared UI Text and Input/Textarea resolve exact strings; bottom tab titles use the same resolver. Dynamic strings, nested/mixed text, native third-party UI, system alerts and protected routes/wording are not covered. The editor never mutates action IDs or user records. Task, habit, reward and penance screens can customize non-action wording; action/status words remain protected. The conservative safety filter is intentional; do not loosen it without a consent and security review.

Manual QA before merge: run yarn typecheck and yarn lint; run both Original and Arcade on Android and web; husband edit a heading and placeholder, navigate away, restart, restore; verify wife login sees defaults, protected routes and safety controls are unchanged, malformed storage falls back, and account switching does not leak labels. Check safe-area spacing and long replacement wrapping. No production deployment is included.
