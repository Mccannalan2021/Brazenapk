import React, { useEffect, useState } from "react";
import { Redirect } from "expo-router";
import { useBM } from "~/lib/bm/provider";
import { R } from "~/lib/bm/routes";
import { Page, ErrorBox, Action, Busy, Skeleton } from "./ui";
import { appInFront, pollDelay } from "~/lib/bm/poll";
import { ModePicker } from "./mode-picker";

/**
 * The one gate in front of every signed-in screen.
 * - `app` (default): needs a linked relationship; otherwise goes to setup.
 * - `setup`: needs a session but no relationship yet; a linked couple goes Home.
 * - `entry` (app/index): sends people where they belong and renders nothing itself.
 * All modes wait for who you are (relationship, profile and engine) and show a retryable error
 * when that can't load. Each screen then loads its own data and shows its own loading state.
 */
export function PrivateGate({
  mode = "app",
  children,
}: {
  mode?: "app" | "setup" | "entry";
  children?: React.ReactNode;
}) {
  const bm = useBM();
  const stuck = !!bm.session && !!bm.error && !bm.loaded;
  // While who-you-are can't load (e.g. the database is waking up), try again on its own,
  // slower while the server keeps failing, and only while the app is on screen.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!stuck) return;
    const next = () => setTries((n) => n + 1);
    const t = setTimeout(() => {
      if (appInFront()) void bm.refresh().finally(next);
      else next();
    }, pollDelay(15000));
    return () => clearTimeout(t);
  }, [stuck, tries]);
  if (!bm.ready || (bm.session && !bm.loaded && !bm.error))
    return <Page>{mode === "app" ? <Skeleton /> : <Busy />}</Page>;
  if (!bm.session) return <Redirect href={R.auth} />;
  if (bm.error && !bm.loaded)
    return (
      <Page>
        <ErrorBox message={bm.error} />
        <Action label="Try again" onPress={() => void bm.refresh()} />
      </Page>
    );
  if (mode === "entry") return <Redirect href={bm.relationship ? R.home : R.setup} />;
  if (mode === "setup") return bm.relationship ? <Redirect href={R.home} /> : <>{children}</>;
  if (!bm.relationship) return <Redirect href={R.setup} />;
  if (!bm.profile?.ui_mode) return <ModePicker firstRun />;
  return <>{children}</>;
}
