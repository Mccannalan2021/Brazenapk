#!/usr/bin/env bash
set -euo pipefail
# Collect local evidence only. No reset, clear-state, install or upload.
[[ "$#" -ge 1 ]] || { echo "Usage: bash scripts/android-perf-audit.sh DEVICE_SERIAL [OUTPUT_DIRECTORY]"; exit 2; }
[[ "$1" != -* && -n "$1" ]] || { echo "Explicit Android device serial required"; exit 2; }
command -v adb >/dev/null
serial="$1"
app=brazen.scott.dev
out="${2:-artifacts/performance}"

[[ "$(adb -s "$serial" get-state)" == "device" ]] || { echo "Selected device is not available"; exit 1; }
adb -s "$serial" shell pm path "$app" | grep -q '^package:' || { echo "Development APK not installed"; exit 1; }
umask 077
mkdir -p "$out"
adb -s "$serial" shell dumpsys gfxinfo "$app" framestats > "$out/gfxinfo.txt"
adb -s "$serial" shell dumpsys meminfo "$app" > "$out/meminfo.txt"
echo "Local Android evidence captured. Reports can contain activity names; review before sharing."
