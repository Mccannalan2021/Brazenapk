# Our Little World

The Lair and pet menu open /pet-world through PrivateGate. Both partners can play and care for the pet. The existing pet menu retains its role-specific feeding, wardrobe, task and currency permissions. Nothing in the new world changes those records.

## Rollout

- Set EXPO_PUBLIC_PET_WORLD=practice for practice. Quick games save best scores per account, relationship, pace and game on the device. Both roles can practice on the same phone. Room changes reset on leaving. The ordinary pet menu still uses real data.
- Set EXPO_PUBLIC_PET_WORLD=off and rebuild to remove the entry points. The route falls back to the original pet menu.
- The pet-only migration was applied to BrazenMalice BE (ponctxvihhgtkxeyczcu). Shared mode is enabled automatically there. Other backends use practice. The SQL file records the applied contract. Do not replay it on this project.

## Contract

bm_pet_world_move(rid, expected, op, n, v) returns the relationship's world plus its revision. Reads initialize the row. Each accepted write locks and advances that revision. A stale request fails and refreshes the board. No offline writes or automatic mutation retries. Realtime invalidates the scoped query with a foreground polling fallback. Invitations appear in the pet screen only. Presence reflects recent app activity.

Care requires different partners for the two steps. Quest confirmation is limited to once per quest per UTC day. Stories require matching choices. Alternating game turns persist with a seed, choices, current player and step. The server checks membership, turn, final symbol and awards. Timing, local gestures and personal scores are client-side. Keep game, room, decor and quest indices stable. Coordinate rule changes with the SQL and test fixture.

Bond XP is separate from the points ledger. Joint care earns 10, games 20, quests and story chapters 30, capped at 150 daily UTC. Level starts at 1 and rises every 100 XP. The scrapbook retains the latest 100 rewards, all chapter decisions and per-game win totals.

## Local verification

Use Node 24 and a temporary installation of PGlite for the SQL test. Run from the app root.

```sh
fixture=$(mktemp -d)
mkdir -p "$fixture/scripts" "$fixture/lib/bm"
cp scripts/test-pet-world.mts "$fixture/scripts/"
cp lib/bm/pet-world.ts "$fixture/lib/bm/"
npm install --prefix "$fixture" @electric-sql/pglite@0.6.3
node "$fixture/scripts/test-pet-world.mts"
```

Run the app typecheck, lint and test:regression scripts. On two linked staging accounts, check that an invitation appears, a move passes the turn, a backgrounded device catches up, a paused game survives a restart, both partners see the same room and chapter, and leaving the relationship revokes access. Verify wardrobe, feeding and balances against the pre-upgrade pet. Check reduced motion, muted audio and narrow screens. Use only test couples.
