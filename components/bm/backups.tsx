import React, { useState } from "react";
import { View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Heading,
  Hint,
  Loading,
  MenuGroup,
  NavigationRow,
  Page,
  Section,
  Sheet,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { errorMessage } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import {
  type Backup,
  type BackupDetail,
  backupApiConfigured,
  deleteBackup,
  getApiStatus,
  getBackup,
  listBackups,
  takeBackup,
} from "~/lib/bm/backup-api";

const STATUS_LABEL: Record<Backup["status"], string> = {
  completed: "All tucked away",
  partial: "Mostly tucked away",
  running: "Not finished",
};

function summary(b: Backup) {
  return (
    STATUS_LABEL[b.status] +
    " · " +
    plural(b.rowCount, "keepsake") +
    (b.tablesFailed ? " · " + plural(b.tablesFailed, "part") + " skipped" : "")
  );
}

/** Safety copies (Us → App & account): copies of your space held by the BrazenMallice API. */
export function BackupsScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const qc = useQueryClient();
  const key = dataKey(uid, rid, "backups");
  const [progress, setProgress] = useState<BackupDetail | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const take = useAction();

  const status = useQuery({
    queryKey: dataKey(uid, rid, "backup-status"),
    enabled: backupApiConfigured,
    queryFn: getApiStatus,
  });
  const list = useQuery({
    queryKey: key,
    enabled: backupApiConfigured && !!uid && !!rid,
    queryFn: () => listBackups(rid),
  });

  if (!backupApiConfigured) {
    return (
      <Page>
        <Heading icon="DatabaseBackup" title="Safety copies" />
        <Hint>Safety copies aren’t switched on in this build yet.</Hint>
      </Page>
    );
  }

  const s = status.data;
  return (
    <Page>
      <Heading
        icon="DatabaseBackup"
        title="Safety copies"
        subtitle="A private copy of everything you can see in your space, kept somewhere else — just in case."
      />
      <Card>
        <Eyebrow>Right now</Eyebrow>
        {status.isPending ? (
          <Hint>Checking on things…</Hint>
        ) : status.error ? (
          <ErrorBox message={errorMessage(status.error)} />
        ) : (
          <View className="gap-1">
            <Text className="text-body">
              {s?.supabase.reachable ? "Your space is answering" : "Your space isn’t answering"}
            </Text>
            <Text className="text-body">
              {s?.database.ok ? "Safe keeping is ready" : "Safe keeping is resting"}
            </Text>
          </View>
        )}
      </Card>
      <View className="gap-3">
        <ErrorBox message={take.error} />
        {!!progress && take.busy && (
          <Hint>
            {"Copying… " +
              (progress.tablesDone + progress.tablesFailed) +
              " of " +
              progress.tablesTotal}
          </Hint>
        )}
        <Action
          icon="ShieldCheck"
          label={take.busy ? "Tucking it away…" : "Take a safety copy"}
          disabled={take.busy || !rid}
          onPress={() =>
            void take.run(async () => {
              setProgress(null);
              try {
                const b = await takeBackup(rid, undefined, setProgress);
                setOpenId(b.id);
              } finally {
                await qc.invalidateQueries({ queryKey: key });
              }
            })
          }
        />
        <Hint>Only you see the copies you take; your partner keeps their own.</Hint>
      </View>
      <Section title="Your copies">
        {list.data === undefined ? (
          <Loading
            error={list.error ? errorMessage(list.error) : undefined}
            onRetry={async () => void (await list.refetch())}
            rows={2}
          />
        ) : list.data.length === 0 ? (
          <Hint>No safety copies yet.</Hint>
        ) : (
          <MenuGroup>
            {list.data.map((b) => (
              <NavigationRow
                key={b.id}
                icon={b.status === "completed" ? "ShieldCheck" : "ShieldAlert"}
                title={formatWhen(b.createdAt)}
                subtitle={summary(b)}
                onPress={() => setOpenId(b.id)}
              />
            ))}
          </MenuGroup>
        )}
      </Section>
      <BackupSheet
        id={openId}
        onClose={() => setOpenId(null)}
        onDeleted={async () => {
          setOpenId(null);
          await qc.invalidateQueries({ queryKey: key });
        }}
      />
    </Page>
  );
}

function BackupSheet({
  id,
  onClose,
  onDeleted,
}: {
  id: string | null;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const [confirming, setConfirming] = useState(false);
  const a = useAction();
  const q = useQuery({
    queryKey: [...dataKey(uid, rid, "backup"), id],
    enabled: !!id,
    queryFn: () => getBackup(id!),
  });
  const close = () => {
    setConfirming(false);
    a.clear();
    onClose();
  };
  const b = q.data;
  const skipped = b?.tables.filter((t) => t.status === "failed") ?? [];
  const kept = b?.tables.filter((t) => t.status === "done" && t.rowCount > 0).length ?? 0;
  return (
    <Sheet
      open={!!id}
      onClose={close}
      eyebrow="Safety copy"
      title={b ? formatWhen(b.createdAt) : "Safety copy"}
    >
      {!b ? (
        <Loading
          error={q.error ? errorMessage(q.error) : undefined}
          onRetry={async () => void (await q.refetch())}
          rows={1}
        />
      ) : (
        <View className="gap-4">
          <Hint>{summary(b) + " from " + plural(kept, "corner") + " of your space."}</Hint>
          {b.status === "running" && (
            <Hint>This copy didn’t finish. Take a fresh one when you’re ready.</Hint>
          )}
          {skipped.length > 0 && (
            <View className="gap-1">
              <Hint>
                {plural(skipped.length, "part") +
                  " couldn’t be copied — usually things only your partner can see:"}
              </Hint>
              <Text className="text-caption text-muted-foreground">
                {skipped.map((t) => t.table.replace(/^bm_/, "").replace(/_/g, " ")).join(", ")}
              </Text>
            </View>
          )}
          <ErrorBox message={a.error} />
          <Action
            danger
            icon="Trash2"
            label={
              confirming ? (a.busy ? "Deleting…" : "Yes, delete this copy") : "Delete this copy"
            }
            disabled={a.busy}
            onPress={() => {
              if (!confirming) return setConfirming(true);
              void a.run(async () => {
                await deleteBackup(b.id);
                setConfirming(false);
                await onDeleted();
              });
            }}
          />
          <Action label="Close" secondary onPress={close} />
        </View>
      )}
    </Sheet>
  );
}
