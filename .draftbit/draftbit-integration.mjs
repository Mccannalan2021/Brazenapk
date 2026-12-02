// Draftbit visual editing only runs inside Draftbit. This no-op keeps references to it working.
export default function draftbit() {
  return { name: "draftbit", hooks: {} };
}
