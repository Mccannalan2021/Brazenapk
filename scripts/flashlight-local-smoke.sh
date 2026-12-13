#!/usr/bin/env bash
set -euo pipefail
# Local synthetic device only. No cloud, video, installs, clears, or credential handling.
[[ "${BRAZEN_SYNTHETIC_QA:-}" == 1 ]] || { echo "Explicit synthetic QA opt-in required."; exit 2; }
[[ $# == 2 && "$1" =~ ^[A-Za-z0-9._:-]+$ && "$2" != -* ]] || { echo "Usage: bash scripts/flashlight-local-smoke.sh DEVICE_SERIAL OUTPUT_JSON"; exit 2; }
for tool in adb flashlight maestro; do command -v "$tool" >/dev/null || { echo "Install verified $tool first."; exit 2; }; done
serial="$1"
out="$2"
[[ ! -e "$out" && ! -L "$out" ]] || { echo "Choose a new output file."; exit 2; }
# Flashlight's local selection can otherwise be ambiguous. Require exactly one attached device.
mapfile -t attached < <(adb devices | awk '$2=="device" { print $1 }')
[[ ${#attached[@]} == 1 && "${attached[0]}" == "$serial" ]] || { echo "Connect only the explicitly chosen synthetic device."; exit 2; }
adb -s "$serial" shell pm path brazen.scott.dev | grep -q '^package:' || { echo "Development APK missing."; exit 2; }
cd "$(dirname "$0")/.."
umask 077
ANDROID_SERIAL="$serial" flashlight test --bundleId brazen.scott.dev --testCommand "maestro --device $serial test .maestro/auth-smoke.yaml" --iterationCount 3 --maxRetries 0 --duration 10000 --resultsFilePath "$out"
echo "Local measurements saved. Review before sharing."
