import React, { useState } from "react";
import { ActivityIndicator, Linking, Pressable, View } from "react-native";
import LucideIcon from "~/lib/icons/LucideIcon";
import {
  DEFAULT_TOY_URL,
  PATTERN_LABEL,
  TOY_PATTERNS,
  TOY_STEPS,
  chooseToy,
  connectToy,
  disconnectToy,
  scanToys,
  setPaused,
  testToy,
  toyName,
  toyReady,
  useToy,
  type PartnerToy,
  type ToyPattern,
} from "~/lib/bm/toy";
import { Action, ErrorBox, Eyebrow, Field, Hint, Sheet, SmallButton, Text } from "./ui";

const INTIFACE_URL = "https://intiface.com/central/";

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <View className="h-7 w-7 items-center justify-center rounded-full border border-tertiary/60 bg-tertiary/10">
        <Text className="text-caption font-semibold text-tertiary">{n}</Text>
      </View>
      <Text className="flex-1 text-body leading-6 text-foreground">{children}</Text>
    </View>
  );
}

/** Connect / choose / test the toy on this phone. Lives in a Sheet on /live. */
export function ToySheet({
  open,
  onClose,
  partnerName,
  partnerToy,
}: {
  open: boolean;
  onClose: () => void;
  /** Set during a live session so the sheet can also show the partner's toy. */
  partnerName?: string;
  partnerToy?: PartnerToy | null;
}) {
  const toy = useToy();
  const [advanced, setAdvanced] = useState(false);
  const [setupWanted, setSetupWanted] = useState(false);
  const [url, setUrl] = useState(toy.url);
  const connecting = toy.status === "connecting";
  const ready = toyReady(toy);
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Bluetooth toy" title="Toys">
      <View className="gap-4 pb-2">
        {!!partnerName && (
          <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
            <LucideIcon
              name={partnerToy?.connected ? "BluetoothConnected" : "Bluetooth"}
              className={
                "h-5 w-5 " + (partnerToy?.connected ? "text-tertiary" : "text-muted-foreground")
              }
            />
            <View className="flex-1">
              <Text className="text-h6">{partnerName + "’s toy"}</Text>
              <Text className="text-caption text-muted-foreground">
                {partnerToy?.connected
                  ? (partnerToy.name || "Connected") + " · your dial is on the live screen"
                  : "Not connected yet. When they connect theirs, a dial appears for you."}
              </Text>
            </View>
          </View>
        )}
        {!!partnerName && <Eyebrow>Your toy</Eyebrow>}
        {toy.status === "off" && !!partnerToy?.connected && !setupWanted && !toy.error ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setSetupWanted(true)}
            className="flex-row items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-3 active:bg-muted"
          >
            <LucideIcon name="Plus" className="h-5 w-5 text-secondary-foreground" />
            <Text className="flex-1 text-body text-secondary-foreground">
              Wearing one too? Connect yours
            </Text>
          </Pressable>
        ) : toy.status !== "ready" ? (
          <>
            <Hint>
              Wearing the toy? Connect it here and your partner can play with it from their phone
              during a live session.
            </Hint>
            <View className="gap-3">
              <Step n={1}>
                Install the free Intiface Central app on this phone (Android, iPhone or computer).
                It speaks Bluetooth to hundreds of toys.
              </Step>
              <Step n={2}>
                Switch your toy on. Don’t pair it in Bluetooth settings or its own app — close
                that app if it’s open.
              </Step>
              <Step n={3}>Open Intiface Central and tap the big Start button.</Step>
              <Step n={4}>Come back here and tap Connect. If asked to allow local devices, say yes.</Step>
            </View>
            <ErrorBox message={toy.error} />
            <Action
              label={connecting ? "Connecting…" : "Connect"}
              disabled={connecting}
              onPress={() => void connectToy(url.trim() || DEFAULT_TOY_URL)}
            />
            <View className="flex-row flex-wrap gap-2">
              <SmallButton
                icon="Download"
                label="Get Intiface Central"
                onPress={() => void Linking.openURL(INTIFACE_URL)}
              />
              <SmallButton
                icon="Settings2"
                label={advanced ? "Hide address" : "Server address"}
                onPress={() => setAdvanced((v) => !v)}
              />
            </View>
            {advanced && (
              <View className="gap-1">
                <Field
                  label="Intiface server address"
                  value={url}
                  onChange={setUrl}
                  placeholder={DEFAULT_TOY_URL}
                />
                <Hint>
                  Leave as {DEFAULT_TOY_URL} when Intiface runs on this phone. Browsers only allow
                  this-device addresses.
                </Hint>
              </View>
            )}
          </>
        ) : (
          <>
            <View className="flex-row items-center gap-2">
              <LucideIcon name="BluetoothConnected" className="h-5 w-5 text-tertiary" />
              <Text className="flex-1 text-h6">
                {ready ? toyName(toy) + " is ready" : "Connected to Intiface Central"}
              </Text>
              {toy.scanning && <ActivityIndicator />}
            </View>
            {!!toy.notice && <Hint>{toy.notice}</Hint>}
            <ErrorBox message={toy.error} />
            {toy.devices.length === 0 ? (
              <Hint>
                {toy.scanning
                  ? "Looking for your toy… keep it switched on and close to your phone."
                  : "No toy found yet. Check it’s on and charged, then search again."}
              </Hint>
            ) : (
              <View className="gap-2">
                <Eyebrow>{toy.devices.length > 1 ? "Choose your toy" : "Found"}</Eyebrow>
                {toy.devices.map((d) => {
                  const on = d.index === toy.deviceIndex;
                  return (
                    <Pressable
                      key={d.index}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={d.name}
                      onPress={() => chooseToy(d.index)}
                      className={
                        "flex-row items-center gap-3 rounded-2xl border px-4 py-3 active:opacity-70 " +
                        (on ? "border-primary bg-primary/15" : "border-border bg-card")
                      }
                    >
                      <LucideIcon
                        name={on ? "CircleCheck" : "Circle"}
                        className={"h-5 w-5 " + (on ? "text-primary" : "text-muted-foreground")}
                      />
                      <Text className="flex-1 text-body">{d.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            <View className="flex-row flex-wrap gap-2">
              <SmallButton icon="Vibrate" label="Test buzz" disabled={!ready} onPress={testToy} />
              <SmallButton
                icon="BluetoothSearching"
                label={toy.scanning ? "Searching…" : "Search again"}
                disabled={toy.scanning}
                onPress={() => void scanToys()}
              />
              <SmallButton icon="Unplug" label="Disconnect" onPress={() => void disconnectToy()} />
            </View>
            <Hint>
              During a live session your partner gets a strength dial for this toy. You can pause
              it any time, and it stops by itself when the session ends, someone says STOP, or the
              connection drops.
            </Hint>
          </>
        )}
      </View>
    </Sheet>
  );
}

function Segments({
  level,
  onPick,
  disabled,
  label,
}: {
  level: number;
  onPick?: (level: number) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <View className="flex-1 flex-row gap-1">
      {Array.from({ length: TOY_STEPS + 1 }, (_, i) => {
        const on = i > 0 && i <= level;
        const cell = (
          <View
            className={"h-6 rounded-full " + (on ? "bg-tertiary" : "bg-muted")}
            style={on ? { opacity: 0.35 + (i / TOY_STEPS) * 0.65 } : undefined}
          />
        );
        return onPick ? (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={label + " " + i * 10 + "%"}
            accessibilityState={{ selected: level === i, disabled: !!disabled }}
            disabled={disabled}
            hitSlop={{ top: 10, bottom: 10 }}
            onPress={() => onPick(i)}
            className="flex-1 active:opacity-70"
          >
            {cell}
          </Pressable>
        ) : (
          <View key={i} className="flex-1">
            {cell}
          </View>
        );
      })}
    </View>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: React.ComponentProps<typeof LucideIcon>["name"];
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className={
        "h-9 w-9 items-center justify-center rounded-full border active:opacity-70 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (danger ? "border-destructive/60 bg-destructive/15" : "border-border bg-card")
      }
    >
      <LucideIcon
        name={icon}
        className={"h-4 w-4 " + (danger ? "text-destructive" : "text-foreground")}
      />
    </Pressable>
  );
}

const percent = (level: number) => (level <= 0 ? "Off" : level * 10 + "%");

/**
 * Compact toy strip for the full-screen live layout: the partner's dial when their toy is on,
 * and a one-line status with pause for my own toy.
 */
export function ToyBar({
  partnerName,
  partnerToy,
  onCommand,
  onOpenSetup,
}: {
  partnerName: string;
  partnerToy: PartnerToy | null;
  onCommand: (level: number, pattern: ToyPattern) => void;
  onOpenSetup: () => void;
}) {
  const toy = useToy();
  const mine = toyReady(toy);
  // A toy that dropped out keeps a slim row so the wearer sees why and can reconnect.
  const dropped = !mine && !!toy.notice && toy.status !== "connecting";
  if (!mine && !dropped && !partnerToy?.connected) return null;
  return (
    <View className="gap-2 rounded-3xl border border-tertiary/40 bg-tertiary/5 p-3">
      {!!partnerToy?.connected && (
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-shrink text-caption uppercase tracking-[1.5px] text-tertiary" numberOfLines={1}>
              {partnerName + "’s toy"}
            </Text>
            <Text className="text-caption text-secondary-foreground" numberOfLines={1}>
              {partnerToy.paused
                ? partnerName + " paused it"
                : percent(partnerToy.level) +
                  (partnerToy.level > 0 ? " · " + PATTERN_LABEL[partnerToy.pattern] : "")}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <Segments
              label={partnerName + "’s toy"}
              level={partnerToy.level}
              disabled={partnerToy.paused}
              onPick={(l) => onCommand(l, partnerToy.pattern)}
            />
            <RoundButton
              icon="Square"
              danger
              label={"Stop " + partnerName + "’s toy"}
              onPress={() => onCommand(0, partnerToy.pattern)}
            />
          </View>
          <View className="flex-row gap-1.5">
            {TOY_PATTERNS.map((p) => {
              const on = p === partnerToy.pattern;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={"Pattern " + PATTERN_LABEL[p]}
                  disabled={partnerToy.paused}
                  onPress={() => onCommand(partnerToy.level || 3, p)}
                  className={
                    "h-8 flex-1 items-center justify-center rounded-full border active:opacity-70 " +
                    (on ? "border-tertiary bg-tertiary/20" : "border-border bg-card") +
                    (partnerToy.paused ? " opacity-50" : "")
                  }
                >
                  <Text className={"text-caption " + (on ? "text-tertiary" : "text-foreground")}>
                    {PATTERN_LABEL[p]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      {!!partnerToy?.connected && (mine || dropped) && <View className="h-px bg-border" />}
      {mine && (
        <View className="flex-row items-center gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toy settings"
            onPress={onOpenSetup}
            className="flex-1 gap-1.5"
          >
            <View className="flex-row items-center gap-2">
              <LucideIcon
                name="Vibrate"
                className={"h-4 w-4 " + (toy.level > 0 && !toy.paused ? "text-tertiary" : "text-muted-foreground")}
              />
              <Text className="flex-1 text-caption text-foreground" numberOfLines={1}>
                {"Your toy · " +
                  (toy.paused
                    ? "paused — commands are ignored"
                    : percent(toy.level) +
                      (toy.level > 0 ? " · " + PATTERN_LABEL[toy.pattern] : ""))}
              </Text>
            </View>
            {toy.notice ? (
              <Text className="text-caption text-muted-foreground" numberOfLines={1}>
                {toy.notice}
              </Text>
            ) : (
              <View className="h-1.5 overflow-hidden rounded-full bg-muted">
                <View
                  className="h-full rounded-full bg-tertiary"
                  style={{ width: `${toy.paused ? 0 : toy.level * 10}%` }}
                />
              </View>
            )}
          </Pressable>
          <RoundButton
            icon={toy.paused ? "Play" : "Pause"}
            label={toy.paused ? "Let my toy run again" : "Pause my toy"}
            onPress={() => setPaused(!toy.paused)}
          />
        </View>
      )}
      {dropped && (
        <View className="flex-row items-center gap-3">
          <LucideIcon name="BluetoothOff" className="h-4 w-4 text-muted-foreground" />
          <Text className="flex-1 text-caption text-muted-foreground" numberOfLines={2}>
            {toy.notice}
          </Text>
          <SmallButton
            icon="RefreshCw"
            label="Reconnect"
            onPress={() => (toy.status === "ready" ? void scanToys() : void connectToy())}
          />
        </View>
      )}
    </View>
  );
}

/** One-line status for menus: "Not connected" / "<name> ready". */
export function useToySummary() {
  const toy = useToy();
  if (toyReady(toy)) return toyName(toy) + " connected";
  if (toy.status === "ready") return "Connected · no toy found yet";
  if (toy.status === "connecting") return "Connecting…";
  return "Connect your Bluetooth toy";
}
