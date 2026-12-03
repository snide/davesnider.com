// Multi-sitting board games.
//
// A game spread over several days is logged in BG Stats as one play per
// sitting, with every sitting except the last marked "ignore for statistics"
// (BGG's `nowinstats`). The final, unflagged play carries the real result.
// This walks one game's plays in date order and works out, for each play, the
// date the game it belongs to was started.

// Two sittings further apart than this aren't the same game — an abandoned
// game shouldn't swallow the next play of that title months later.
export const MAX_SITTING_GAP_DAYS = 21;

export interface SittingPlay {
  id: number;
  playDate: string | null; // YYYY-MM-DD
  noWinStats: boolean;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// Maps each play's id to the date its game was started on an *earlier* sitting,
// or null when the play is itself the start (or a regular one-sitting play).
// All plays passed in must be of the same game.
export function computeStartedDates(plays: SittingPlay[]): Map<number, string | null> {
  const result = new Map<number, string | null>();

  // BGG play ids don't reflect play order (a bulk upload assigns them in
  // reverse), so on the same day put flagged sittings ahead of the finish.
  const ordered = plays
    .filter((p): p is SittingPlay & { playDate: string } => Boolean(p.playDate))
    .sort((a, b) => a.playDate.localeCompare(b.playDate) || Number(b.noWinStats) - Number(a.noWinStats) || a.id - b.id);

  let runStart: string | null = null;
  let lastSitting: string | null = null;

  for (const play of ordered) {
    if (runStart && lastSitting && daysBetween(lastSitting, play.playDate) > MAX_SITTING_GAP_DAYS) {
      runStart = null;
    }

    result.set(play.id, runStart);

    if (play.noWinStats) {
      runStart ??= play.playDate;
      lastSitting = play.playDate;
    } else {
      // An unflagged play finishes the game (or is a regular one-sitting play)
      runStart = null;
      lastSitting = null;
    }
  }

  for (const play of plays) {
    if (!result.has(play.id)) result.set(play.id, null);
  }

  return result;
}
