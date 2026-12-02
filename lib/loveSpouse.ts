// loveSpouse.ts

// Broadcasts the MuSe / Love Spouse commands from an Expo (Draftbit) app on Android.

// Needs the npm package "munim-bluetooth" 0.8.x (+ react-native-nitro-modules) and a native build on a real phone.

// Use it for your own toy only: the broadcast moves every compatible toy in range.

//

// Example:

//   await askPermissions();

//   await sendCode(CODES.all.s1);   // speed 1, all channels

//   await stopToy();                // stop, then go silent after 2 s

import { PermissionsAndroid, Platform } from 'react-native';

// Loaded lazily so the web/PWA build of the same project still starts.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ble = (): typeof import('munim-bluetooth') => require('munim-bluetooth');

// Manufacturer data = company ID 0x00FF (sent little-endian: FF 00) + 8-byte header + 3-byte code.
// The library writes the company ID itself, so the payload is header + code only.

const COMPANY_ID = 0x00ff;

const HEADER = '6DB643CE97FE427C';

// 16-bit UUID 0xAE8F written in full: munim-bluetooth 0.8.x only parses the long form.
// Android still puts it on air as the 2-byte short UUID, so the packet is unchanged.
const SERVICE_UUID = '0000AE8F-0000-1000-8000-00805F9B34FB';

// Advertising interval in 0.625 ms units: 400 = 250 ms (Android INTERVAL_MEDIUM, "balanced").
const INTERVAL = 400;

export const CODES = {

  all: { stop: 'E5157D', s1: 'E49C6C', s2: 'E7075E', s3: 'E68E4F' },

  ch1: { stop: 'D5964C', s1: 'D41F5D', s2: 'D7846F', s3: 'D60D7E' }, // 2-channel toys only

  ch2: { stop: 'A5113F', s1: 'A4982E', s2: 'A7031C', s3: 'A68A0D' }, // 2-channel toys only

} as const;

let stopTimer: ReturnType<typeof setTimeout> | undefined;

// The advertising set currently on air (resolves to its id once Android starts it).
let current: Promise<string> | null = null;

/** Stops one advertising set, waiting for it to start first if it hasn't yet. */
function release(set: Promise<string> | null): void {
  set?.then(
    (id) => ble().stopExtendedAdvertising(id),
    () => undefined,
  );
}

export async function askPermissions(): Promise<boolean> {

  if (Platform.OS !== 'android') return false; // iOS cannot send this advertisement

  if (Number(Platform.Version) < 31) return true; // Android 11 and older: manifest permissions are enough

  const result = await PermissionsAndroid.requestMultiple([

    PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,

    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,

  ]);

  return Object.values(result).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);

}

/**
 * Broadcast one 3-byte code (6 hex characters) until the next call or stopToy().
 * Resolves once Android is broadcasting; rejects with the reason if it can't.
 * Uses a legacy, non-connectable, non-scannable advertisement so the data is in the main
 * packet every compatible toy listens for (needs Android 8+ with LE extended advertising support).
 */
export async function sendCode(code: string): Promise<void> {

  if (!/^[0-9A-Fa-f]{6}$/.test(code)) throw new Error('code must be 6 hex characters');

  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = undefined;

  // Only one code on air at a time: take the previous one down first.
  release(current);

  const next = ble().startExtendedAdvertising({
    serviceUUIDs: [SERVICE_UUID],
    manufacturerDataEntries: [{ companyId: COMPANY_ID, data: (HEADER + code).toUpperCase() }],
    legacyMode: true,
    connectable: false,
    scannable: false,
    interval: INTERVAL,
  });
  current = next;

  try {
    await next;
  } catch (error) {
    if (current === next) current = null;
    throw error;
  }

}

/** Stop the toy: broadcast "stop all" for 2 seconds, then stop advertising. Also call on screen exit. */
export async function stopToy(): Promise<void> {

  const silence = () => {
    stopTimer = undefined;
    release(current);
    current = null;
    ble().stopAdvertising(); // also stops any advertising set still running
  };

  try {
    await sendCode(CODES.all.stop);
  } catch (error) {
    silence(); // couldn't send "stop": at least make sure nothing else stays on air
    throw error;
  }

  stopTimer = setTimeout(silence, 2000);

}
