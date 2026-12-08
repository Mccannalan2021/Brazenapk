#!/usr/bin/env bash
set -euo pipefail
# Requires an already installed dev APK, Android SDK adb and Maestro CLI.
# No builds, releases, account mutations or cloud uploads.
[[ "${BRAZEN_SYNTHETIC_QA:-}" == "1" ]] || { echo "Use a dedicated synthetic QA device; set BRAZEN_SYNTHETIC_QA=1 to confirm."; exit 1; }
command -v adb >/dev/null
command -v maestro >/dev/null
app=brazen.scott.dev
adb shell pm path "$app" | grep -q '^package:'
out="${1:-artifacts/performance}"
mkdir -p "$out"
adb shell dumpsys gfxinfo "$app" reset >/dev/null
maestro test --format junit --output "$out/maestro.xml" .maestro/auth-smoke.yaml
adb shell dumpsys gfxinfo "$app" framestats > "$out/gfxinfo.txt"
adb shell dumpsys meminfo "$app" > "$out/meminfo.txt"
echo "Local QA evidence: $out"
