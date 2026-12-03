import { activityBggTable, activityTable } from '#db/schema.js';
import { computeStartedDates } from '#lib/server/bggSessions.js';
import { db } from '#lib/server/db.js';
import { uploadImageToR2WithHash } from '#lib/server/r2.js';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';

function isAuthorized(request: Request): boolean {
  const authHeader = request.headers.get('Authorization');
  const expectedToken = process.env.ACTIVITY_INGEST_TOKEN;
  return Boolean(expectedToken) && authHeader === `Bearer ${expectedToken}`;
}

// The worker reads this before syncing so it only pulls the delta from BGG:
// the latest play date it should fetch from, and the games it already has
// metadata for (so it can skip those `thing` lookups).
export const GET: RequestHandler = async ({ request }) => {
  if (!process.env.ACTIVITY_INGEST_TOKEN) {
    return Response.json({ error: 'Server configuration error' }, { status: 500 });
  }
  if (!isAuthorized(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const latest = await db
    .select({ playDate: activityBggTable.playDate })
    .from(activityBggTable)
    .orderBy(desc(activityBggTable.playDate))
    .limit(1)
    .get();

  const games = await db.selectDistinct({ gameId: activityBggTable.gameId }).from(activityBggTable);

  return Response.json({ latestPlayDate: latest?.playDate ?? null, gameIds: games.map((g) => g.gameId) });
};

interface BggItem {
  externalId: string; // Play ID
  timestamp: number;
  title: string; // Game name
  url: string; // Link to game on BGG
  thumbnailUrl?: string; // BGG box art (uploaded to R2 on ingest)
  gameId: number;
  gameYear?: number;
  playDate: string; // YYYY-MM-DD
  location?: string;
  numPlayers?: number;
  won?: boolean;
  coop?: boolean;
  comments?: string;
  incomplete?: boolean;
  noWinStats?: boolean; // One sitting of a longer game (BG Stats "ignore for statistics")
}

interface IngestPayload {
  items: BggItem[];
  deletedIds?: string[];
}

export const POST: RequestHandler = async ({ request }) => {
  // Validate bearer token
  if (!process.env.ACTIVITY_INGEST_TOKEN) {
    return Response.json({ error: 'Server configuration error' }, { status: 500 });
  }
  if (!isAuthorized(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const payload: IngestPayload = await request.json();
    const results = {
      created: 0,
      updated: 0,
      skipped: 0,
      deleted: 0,
      errors: [] as string[]
    };

    // A full backlog has many plays of the same game; cache the R2 upload per
    // source URL so we only fetch + store each piece of box art once.
    const boxArtCache = new Map<string, string | null>();
    const uploadBoxArt = async (url: string | undefined): Promise<string | null> => {
      if (!url) return null;
      if (boxArtCache.has(url)) return boxArtCache.get(url)!;
      const r2Url = await uploadImageToR2WithHash(url, 'bgg');
      boxArtCache.set(url, r2Url);
      return r2Url;
    };

    // Handle deletions
    if (payload.deletedIds && payload.deletedIds.length > 0) {
      const toDelete = await db
        .select()
        .from(activityTable)
        .where(and(eq(activityTable.type, 'bgg'), inArray(activityTable.externalId, payload.deletedIds)));

      for (const activity of toDelete) {
        await db.delete(activityTable).where(eq(activityTable.id, activity.id));
        results.deleted++;
      }
    }

    // Games whose plays changed, so their multi-sitting chains get re-derived
    const touchedGameIds = new Set<number>();

    // Process items
    for (const item of payload.items) {
      try {
        // Check for existing item
        const existing = await db
          .select()
          .from(activityTable)
          .where(and(eq(activityTable.type, 'bgg'), eq(activityTable.externalId, item.externalId)))
          .get();

        if (existing) {
          // BGG plays can be edited after they're first logged — e.g. a score
          // or win/loss recorded an hour later. Re-check every per-play field
          // and update in place. We deliberately leave the activity row's
          // timestamp untouched so an edit doesn't reorder the feed.
          // (Game-level metadata — box art, year, coop — isn't sent on
          // re-fetches of known games, so it's not compared here.)
          const existingDetails = await db
            .select()
            .from(activityBggTable)
            .where(eq(activityBggTable.activityId, existing.id))
            .get();

          const next = {
            title: item.title,
            playDate: item.playDate,
            location: item.location || null,
            numPlayers: item.numPlayers ?? null,
            won: item.won ?? null,
            comments: item.comments || null,
            incomplete: item.incomplete ?? false,
            noWinStats: item.noWinStats ?? false
          };

          const changed =
            existingDetails == null ||
            next.title !== existingDetails.title ||
            next.playDate !== existingDetails.playDate ||
            next.location !== existingDetails.location ||
            next.numPlayers !== existingDetails.numPlayers ||
            next.won !== existingDetails.won ||
            next.comments !== existingDetails.comments ||
            next.incomplete !== Boolean(existingDetails.incomplete) ||
            next.noWinStats !== Boolean(existingDetails.noWinStats);

          if (changed) {
            touchedGameIds.add(item.gameId);
            await db.update(activityBggTable).set(next).where(eq(activityBggTable.activityId, existing.id));
            results.updated++;
          } else {
            results.skipped++;
          }
          continue;
        }

        // Resolve game metadata. The worker sends it only for games we don't
        // already have; for known games, reuse it from an existing play so we
        // don't re-upload box art or refetch from BGG.
        let boxArtR2Url: string | null;
        let gameYear: number | null;
        let coop: boolean | null;
        if (item.thumbnailUrl || item.gameYear != null || item.coop != null) {
          boxArtR2Url = await uploadBoxArt(item.thumbnailUrl);
          gameYear = item.gameYear ?? null;
          coop = item.coop ?? null;
        } else {
          const prior = await db
            .select({
              thumbnailUrl: activityBggTable.thumbnailUrl,
              gameYear: activityBggTable.gameYear,
              coop: activityBggTable.coop
            })
            .from(activityBggTable)
            .where(eq(activityBggTable.gameId, item.gameId))
            .limit(1)
            .get();
          boxArtR2Url = prior?.thumbnailUrl ?? null;
          gameYear = prior?.gameYear ?? null;
          coop = prior?.coop ?? null;
        }

        // Insert the activity row and its BGG detail row together so a failure
        // on the detail insert can't leave an orphaned activity row (which would
        // otherwise render as a card with null details).
        await db.transaction(async (tx) => {
          const [activity] = await tx
            .insert(activityTable)
            .values({
              type: 'bgg',
              externalId: item.externalId,
              timestamp: item.timestamp,
              isPrivate: false,
              isThreadRoot: true,
              threadLatestTimestamp: item.timestamp
            })
            .returning();

          await tx.insert(activityBggTable).values({
            activityId: activity.id,
            title: item.title,
            thumbnailUrl: boxArtR2Url,
            gameId: item.gameId,
            gameYear,
            playDate: item.playDate,
            location: item.location || null,
            numPlayers: item.numPlayers ?? null,
            won: item.won ?? null,
            coop,
            comments: item.comments || null,
            incomplete: item.incomplete ?? false,
            noWinStats: item.noWinStats ?? false
          });
        });

        touchedGameIds.add(item.gameId);
        results.created++;
      } catch (err) {
        results.errors.push(
          `Failed to process item ${item.externalId}: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      }
    }

    // Re-derive "game started on" for every play of the games that changed. A
    // new, edited or backdated sitting can shift the chain for its neighbours,
    // so this is recomputed from the game's whole history rather than patched.
    for (const gameId of touchedGameIds) {
      try {
        const plays = await db
          .select({
            id: activityBggTable.id,
            playDate: activityBggTable.playDate,
            noWinStats: activityBggTable.noWinStats,
            startedDate: activityBggTable.startedDate
          })
          .from(activityBggTable)
          .where(eq(activityBggTable.gameId, gameId));

        const startedDates = computeStartedDates(plays.map((p) => ({ ...p, noWinStats: Boolean(p.noWinStats) })));
        for (const play of plays) {
          const startedDate = startedDates.get(play.id) ?? null;
          if (startedDate !== play.startedDate) {
            await db.update(activityBggTable).set({ startedDate }).where(eq(activityBggTable.id, play.id));
          }
        }
      } catch (err) {
        results.errors.push(
          `Failed to chain sittings for game ${gameId}: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      }
    }

    return Response.json({ success: true, results });
  } catch (err) {
    return Response.json(
      { error: 'Internal Server Error', message: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
};
