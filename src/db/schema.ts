import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const filesTable = sqliteTable(
  'files',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fileId: text('fileId').notNull().unique(),
    url: text('url'),
    originalUploadDate: integer('original_upload_date', { mode: 'timestamp' }),
    visionLabel: text('vision_label', { mode: 'json' }),
    dominantColors: text('dominant_colors', { mode: 'json' }),
    dominantColor: text('dominant_color'),
    textContent: text('text_content'),
    focusColor: text('focus_color'),
    fileTypeCategory: text('file_type_category').notNull().default('unknown'),
    isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false)
  },
  (table) => {
    return {
      idxFileId: index('idx_file_id').on(table.fileId),
      idxOriginalUploadDate: index('idx_original_upload_date').on(table.originalUploadDate),
      idxFileTypeCategory: index('idx_file_type_category').on(table.fileTypeCategory),
      idxIsHidden: index('idx_is_hidden').on(table.isHidden),
      idxIsFavorite: index('idx_is_favorite').on(table.isFavorite)
    };
  }
);

export type VisionLabel = {
  mid: string;
  score: number;
  locale: string;
  locations: unknown[];
  confidence: number;
  properties: unknown[];
  topicality: number;
  description: string;
  boundingPoly: unknown | null;
}[];

export type DominantColor = {
  hex: string;
  pct: number;
};

export type DominantColors = DominantColor[];

export type SelectFileBase = typeof filesTable.$inferSelect;
export type SelectFile = Omit<SelectFileBase, 'visionLabel' | 'dominantColors'> & {
  visionLabel: VisionLabel | null;
  dominantColors: DominantColors | null;
};

export const linksTable = sqliteTable('links', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  url: text('url').notNull(),
  comment: text('comment'),
  tags: text('tags'),
  // Hidden from the public /links page. A hidden link can still appear in the
  // activity feed when tagged "activity" — hence not "private".
  isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(strftime('%s', 'now'))`)
});

export type SelectLink = typeof linksTable.$inferSelect;

export const galleryTable = sqliteTable('gallery', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique()
});

export type SelectGallery = typeof galleryTable.$inferSelect;

export const galleryToFilesTable = sqliteTable(
  'gallery_to_files',
  {
    galleryId: integer('gallery_id')
      .notNull()
      .references(() => galleryTable.id, { onDelete: 'cascade' }),
    fileId: integer('file_id')
      .notNull()
      .references(() => filesTable.id, { onDelete: 'cascade' })
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.galleryId, table.fileId] })
    };
  }
);

export type SelectGalleryToFile = typeof galleryToFilesTable.$inferSelect;

// Activity Feed Tables

export const VALID_ACTIVITY_TYPES = [
  'plex',
  'github',
  'bluesky',
  'reddit',
  'hackernews',
  'bgg',
  'steam',
  'link',
  'flight',
  'book'
] as const;
export type ActivityType = (typeof VALID_ACTIVITY_TYPES)[number];

export const activityTable = sqliteTable(
  'activity',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    type: text('type', { enum: VALID_ACTIVITY_TYPES }).notNull(),
    externalId: text('external_id').notNull(),
    timestamp: integer('timestamp').notNull(),
    isPrivate: integer('is_private', { mode: 'boolean' }).notNull().default(false),
    // Threading support: true for non-Bluesky and Bluesky thread roots
    isThreadRoot: integer('is_thread_root', { mode: 'boolean' }).notNull().default(true),
    // For thread roots, this is the max timestamp of all posts in the thread
    threadLatestTimestamp: integer('thread_latest_timestamp'),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`)
  },
  (table) => {
    return {
      idxType: index('idx_activity_type').on(table.type),
      idxTimestamp: index('idx_activity_timestamp').on(table.timestamp),
      uniqueTypeExternalId: uniqueIndex('idx_activity_type_external_id').on(table.type, table.externalId),
      // Index for efficient feed queries: get thread roots sorted by latest activity
      idxThreadFeed: index('idx_activity_thread_feed').on(table.isThreadRoot, table.threadLatestTimestamp)
    };
  }
);

export type SelectActivity = typeof activityTable.$inferSelect;
export type InsertActivity = typeof activityTable.$inferInsert;

// Plex Activity
export const VALID_PLEX_MEDIA_TYPES = ['movie', 'show', 'episode'] as const;
export type PlexMediaType = (typeof VALID_PLEX_MEDIA_TYPES)[number];

export type PlexEpisode = {
  imdbId: string; // Episode IMDB ID (e.g., "tt0572230")
  title: string; // "Regeneration"
  season: number; // 2
  episode: number; // 23
  posterUrl?: string; // Episode poster (R2)
  watchedAt: number; // Unix timestamp
  rating?: number; // 1-5 per-episode rating
};

export const activityPlexTable = sqliteTable(
  'activity_plex',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    thumbnailUrl: text('thumbnail_url'),
    mediaType: text('media_type', { enum: VALID_PLEX_MEDIA_TYPES }).notNull(),
    imdbId: text('imdb_id'),
    imdbUrl: text('imdb_url'),
    year: integer('year'),
    duration: integer('duration'),
    director: text('director'),
    review: text('review'),
    rating: integer('rating'),
    episodes: text('episodes', { mode: 'json' }).$type<PlexEpisode[]>()
  },
  (table) => ({
    idxActivityId: index('idx_plex_activity_id').on(table.activityId)
  })
);

export type SelectActivityPlex = typeof activityPlexTable.$inferSelect;
export type InsertActivityPlex = typeof activityPlexTable.$inferInsert;

// Book Activity (manual adds — Kindle ebooks, Libby audiobooks, print)
export const VALID_BOOK_FORMATS = ['ebook', 'audiobook', 'print'] as const;
export type BookFormat = (typeof VALID_BOOK_FORMATS)[number];

export const activityBookTable = sqliteTable(
  'activity_book',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    author: text('author'),
    thumbnailUrl: text('thumbnail_url'), // R2-hosted cover
    openLibraryKey: text('open_library_key'), // Work OLID, e.g. "OL27448W"
    openLibraryUrl: text('open_library_url'),
    coverId: integer('cover_id'), // Open Library cover_i (null when a cover URL override was used)
    year: integer('year'), // First publish year
    format: text('format', { enum: VALID_BOOK_FORMATS }).notNull(),
    review: text('review'),
    rating: integer('rating') // 1-5
  },
  (table) => ({
    idxActivityId: index('idx_book_activity_id').on(table.activityId)
  })
);

export type SelectActivityBook = typeof activityBookTable.$inferSelect;
export type InsertActivityBook = typeof activityBookTable.$inferInsert;

// GitHub Activity
export const VALID_GITHUB_EVENT_TYPES = [
  'push',
  'pr_opened',
  'pr_merged',
  'issue_opened',
  'issue_comment',
  'release',
  'star'
] as const;
export type GithubEventType = (typeof VALID_GITHUB_EVENT_TYPES)[number];

export const activityGithubTable = sqliteTable(
  'activity_github',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    url: text('url'),
    eventType: text('event_type', { enum: VALID_GITHUB_EVENT_TYPES }).notNull(),
    repo: text('repo').notNull(),
    ref: text('ref'),
    prNumber: integer('pr_number'),
    commitSha: text('commit_sha'),
    commitMessage: text('commit_message')
  },
  (table) => ({
    idxActivityId: index('idx_github_activity_id').on(table.activityId)
  })
);

export type SelectActivityGithub = typeof activityGithubTable.$inferSelect;
export type InsertActivityGithub = typeof activityGithubTable.$inferInsert;

// Bluesky Authors (normalized table for author info)
export const blueskyAuthorsTable = sqliteTable('bluesky_authors', {
  did: text('did').primaryKey(),
  handle: text('handle').notNull(),
  displayName: text('display_name'),
  avatar: text('avatar'),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date())
});

export type SelectBlueskyAuthor = typeof blueskyAuthorsTable.$inferSelect;
export type InsertBlueskyAuthor = typeof blueskyAuthorsTable.$inferInsert;

// Bluesky Activity
export type BlueskyFacet = {
  index: { byteStart: number; byteEnd: number };
  features: Array<{
    $type: string;
    did?: string;
    uri?: string;
    tag?: string;
  }>;
};

export type BlueskyThreadPost = {
  uri: string;
  authorDid: string;
  postText: string;
  createdAt: string;
  images?: string[];
  video?: string; // HLS playlist URL (CORS blocked, use thumbnail instead)
  videoThumbnail?: string; // Thumbnail for video preview
  facets?: BlueskyFacet[];
  replyParentUri?: string; // URI of the post this is replying to (for thread ordering)
};

export const activityBlueskyTable = sqliteTable(
  'activity_bluesky',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    authorDid: text('author_did').references(() => blueskyAuthorsTable.did),
    postText: text('post_text').notNull(),
    isReply: integer('is_reply', { mode: 'boolean' }).notNull().default(false),
    replyToUri: text('reply_to_uri'),
    rootUri: text('root_uri'),
    images: text('images', { mode: 'json' }).$type<string[]>(),
    facets: text('facets', { mode: 'json' }).$type<BlueskyFacet[]>(),
    threadPosts: text('thread_posts', { mode: 'json' }).$type<BlueskyThreadPost[]>()
  },
  (table) => ({
    idxActivityId: index('idx_bluesky_activity_id').on(table.activityId),
    idxRootUri: index('idx_bluesky_root_uri').on(table.rootUri)
  })
);

export type SelectActivityBluesky = typeof activityBlueskyTable.$inferSelect;
export type InsertActivityBluesky = typeof activityBlueskyTable.$inferInsert;

// Reddit Activity
export const VALID_REDDIT_ITEM_TYPES = ['submission', 'comment'] as const;
export type RedditItemType = (typeof VALID_REDDIT_ITEM_TYPES)[number];

export const activityRedditTable = sqliteTable(
  'activity_reddit',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    url: text('url'),
    subreddit: text('subreddit').notNull(),
    itemType: text('item_type', { enum: VALID_REDDIT_ITEM_TYPES }).notNull(),
    body: text('body'),
    score: integer('score'),
    editedAt: integer('edited_at')
  },
  (table) => ({
    idxActivityId: index('idx_reddit_activity_id').on(table.activityId)
  })
);

export type SelectActivityReddit = typeof activityRedditTable.$inferSelect;
export type InsertActivityReddit = typeof activityRedditTable.$inferInsert;

// Hacker News Activity
export const VALID_HN_ITEM_TYPES = ['story', 'comment', 'ask', 'show'] as const;
export type HnItemType = (typeof VALID_HN_ITEM_TYPES)[number];

export const activityHackernewsTable = sqliteTable(
  'activity_hackernews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    url: text('url'),
    itemType: text('item_type', { enum: VALID_HN_ITEM_TYPES }).notNull(),
    body: text('body'),
    hnScore: integer('hn_score'),
    commentCount: integer('comment_count'),
    parentId: integer('parent_id'), // Immediate parent (for comments)
    rootId: integer('root_id') // Root story ID (for thread grouping)
  },
  (table) => ({
    idxActivityId: index('idx_hackernews_activity_id').on(table.activityId)
  })
);

export type SelectActivityHackernews = typeof activityHackernewsTable.$inferSelect;
export type InsertActivityHackernews = typeof activityHackernewsTable.$inferInsert;

// BoardGameGeek Activity
export const activityBggTable = sqliteTable(
  'activity_bgg',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title'),
    thumbnailUrl: text('thumbnail_url'), // R2-hosted box art
    gameId: integer('game_id').notNull(), // BGG game ID
    gameYear: integer('game_year'), // Year the game was published
    playDate: text('play_date'), // YYYY-MM-DD format from BGG
    location: text('location'),
    numPlayers: integer('num_players'),
    won: integer('won', { mode: 'boolean' }), // Whether you won (null if not recorded)
    coop: integer('coop', { mode: 'boolean' }), // Whether the game is cooperative
    comments: text('comments'),
    incomplete: integer('incomplete', { mode: 'boolean' }).default(false),
    // BG Stats "ignore for statistics": one sitting of a game that wasn't
    // finished that day, so it carries no win/loss
    noWinStats: integer('no_win_stats', { mode: 'boolean' }).default(false),
    // When this play continues or finishes a game begun on an earlier sitting,
    // the date of that first sitting (YYYY-MM-DD). Derived on ingest — see
    // src/lib/server/bggSessions.ts
    startedDate: text('started_date')
  },
  (table) => ({
    idxActivityId: index('idx_bgg_activity_id').on(table.activityId)
  })
);

export type SelectActivityBgg = typeof activityBggTable.$inferSelect;
export type InsertActivityBgg = typeof activityBggTable.$inferInsert;

// Steam Activity
export type SteamAchievement = {
  id: string; // API name
  name: string; // Display name
  description?: string;
  iconUrl?: string;
  unlockedAt: number; // Unix timestamp
};

export const activitySteamTable = sqliteTable(
  'activity_steam',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    // Game info
    appId: integer('app_id').notNull(),
    gameTitle: text('game_title').notNull(),
    gameHeaderUrl: text('game_header_url'), // 460x215 header image
    gamePosterUrl: text('game_poster_url'), // 600x900 vertical box art
    gameYear: integer('game_year'),
    gameDeveloper: text('game_developer'),
    // Achievements (grouped by session)
    achievements: text('achievements', { mode: 'json' }).$type<SteamAchievement[]>(),
    // Total lifetime playtime in minutes, snapshotted at this activity's generation.
    // The per-session delta is derived by diffing against the prior activity for the game.
    playtimeTotal: integer('playtime_total')
  },
  (table) => ({
    idxActivityId: index('idx_steam_activity_id').on(table.activityId),
    idxAppId: index('idx_steam_app_id').on(table.appId)
  })
);

export type SelectActivitySteam = typeof activitySteamTable.$inferSelect;
export type InsertActivitySteam = typeof activitySteamTable.$inferInsert;

// A Steam detail row plus the derived per-session playtime (minutes) shown in the
// feed. Computed at read time by diffing playtimeTotal against the prior activity
// for the same game; null when the session can't be determined.
export type SteamDetailWithSession = SelectActivitySteam & { playtimeSession: number | null };

// Link (bookmark) Activity
// Created when a row in `links` is tagged "activity" (written by the bookmarks
// TUI alongside the link itself). externalId on `activity` is String(links.id).
export const activityLinkTable = sqliteTable(
  'activity_link',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    // Source bookmark; not a FK so deleting a link can't fail the cascade path
    linkId: integer('link_id').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    comment: text('comment'),
    tags: text('tags')
  },
  (table) => ({
    idxActivityId: index('idx_link_activity_id').on(table.activityId),
    idxLinkId: index('idx_link_link_id').on(table.linkId)
  })
);

export type SelectActivityLink = typeof activityLinkTable.$inferSelect;
export type InsertActivityLink = typeof activityLinkTable.$inferInsert;

// Flight (MSFS) Activity
// Pushed by the flight-recorder process on the sim PC at flight end.
// Track points are [lat, lon, altitudeFt, tOffsetSec] where tOffsetSec is
// seconds since departureTs — simplified on the PC to a few hundred points.
export type FlightTrackPoint = [number, number, number, number];

// Sim pauses excised from the flight's time base: t = offset (flight time)
// where the pause occurred, sec = wall-clock length removed.
export type FlightPause = { t: number; sec: number };

// Photo-mode screenshot pinned to a moment in the flight: R2 URL plus the
// compressed flight-time offset and the position where it was taken.
export type FlightPhoto = { url: string; t: number; lat: number; lon: number };

// Uniform time-downsampled telemetry series for the card's charts (parallel
// arrays keyed by tOffsetSec). Separate from `track`, whose simplification is
// geometry-driven.
export type FlightChannels = {
  t: number[];
  ias: number[]; // indicated airspeed, kt
  gs: number[]; // ground speed, kt
  windKt: number[];
  windDir: number[]; // degrees
  inCloud: number[]; // 0/1
  rpm?: number[]; // engine 1; absent on early recordings
  fuelFlow?: number[]; // GPH, derived from the fuel-quantity slope (5-min window); absent on early recordings
  fuel?: number[]; // total fuel remaining, gal; absent on early recordings
  ground?: number[]; // terrain elevation under the flight, ft MSL; absent early
  oat?: number[]; // outside air temperature, °C; absent on early recordings
};

// Fuel/time/distance per flight phase (taxi = on the ground, climb/descent =
// smoothed VS beyond ±300 fpm, cruise = the rest). Summed from per-second
// fuel-quantity drops, so a mid-flight refuel doesn't poison a phase.
export type FlightFuelPhase = { sec: number; gal: number; nm: number };
export type FlightFuelPhases = {
  taxi: FlightFuelPhase;
  climb: FlightFuelPhase;
  cruise: FlightFuelPhase;
  descent: FlightFuelPhase;
};

// One touchdown of a landing. Descent-rate readings are negative = down;
// `fpm` is the hardest of them. Signs: bank positive = right wing low, pitch
// positive = nose up, crab positive = nose right of the ground track, x
// positive = right of the centerline (see flight-recorder/landing.py).
export type FlightTouchdown = {
  t: number; // seconds after the first touchdown
  fpm: number | null;
  sensorFpm: number | null; // PLANE_TOUCHDOWN_NORMAL_VELOCITY
  vsFpm: number | null; // last airborne VSI sample
  worldVsFpm: number | null; // last airborne true vertical velocity sample
  g: number | null; // peak G within a second
  bankDeg: number | null;
  pitchDeg: number | null;
  crabDeg: number | null;
  driftKt: number | null; // sideways body velocity
  iasKt: number;
  gsKt: number;
  x: number; // ft right of the centerline (or of the approach line)
  d: number; // ft past the threshold (or past the first touchdown)
  gear: 'nose' | 'left' | 'right' | 'mains' | 'all' | null; // which wheel(s) hit first
  // Ambient wind at the wheels, split against the runway heading (true);
  // crosswind positive = from the right. Absent on early recordings.
  windKt?: number | null;
  windDirDeg?: number | null;
  headwindKt?: number | null;
  crosswindKt?: number | null;
};

// One landing as a high-rate segment (short final through the rollout, 10 Hz
// near the ground, ≤600 points; parallel arrays keyed by `t` = seconds from
// the first touchdown) in a runway-aligned frame, plus per-touchdown records
// and rollout quality. `runway` is null when the airport's runways were not
// in OurAirports; the frame is then the approach course through the first
// touchdown and `touchdownFt` is null. A touch-and-go is a landing too:
// `kind` says so, its rollout is the ground roll up to `liftoffT`, and the
// segment runs a few seconds into the climb-out.
export type FlightLanding = {
  kind: 'stop' | 'touchAndGo';
  // What the wheels (or floats) came down on; absent/unknown on recordings
  // before the SURFACE TYPE channel. Water landings have no runway, no
  // gear-first and no threshold distance.
  surface?: 'water' | 'land' | 'unknown';
  // The sim flagged a crash between the first touchdown and the end of the
  // segment (CRASH FLAG / CRASH SEQUENCE); the strip draws the last
  // touchdown as an X. Absent on recordings before the channel.
  crash?: boolean | null;
  touchdownT: number; // flight-clock offset of the first touchdown
  liftoffT: number | null; // touch-and-go: seconds after the first touchdown the wheels left again
  t: number[];
  agl: number[]; // ft above the wheels-on-ground reading
  vs: number[]; // fpm
  ias: number[]; // kt
  g: number[];
  bank: number[]; // deg, positive = right wing low
  x: number[]; // ft right of centerline
  d: number[]; // ft along the runway
  hdg?: number[]; // true heading, deg; absent on recordings without it
  touchdowns: FlightTouchdown[];
  runway: { ident: string; headingDeg: number; lengthFt: number; widthFt: number } | null;
  touchdownFt: number | null; // first touchdown past the threshold
  rolloutEndT: number | null; // seconds after touchdown the roll along the runway ended (turn-off or taxi speed)
  centerlineMaxFt: number | null; // worst offset while rolling above 25 kt
  headingMaxDeg: number | null; // worst heading excursion from the runway heading
  floatSec: number | null; // ten feet to the wheels
  windMinKt?: number | null; // gust range over the last 30 s of the approach
  windMaxKt?: number | null;
  gearFirst: FlightTouchdown['gear'];
};

export const activityFlightTable = sqliteTable(
  'activity_flight',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activityTable.id, { onDelete: 'cascade' }),
    title: text('title').notNull(), // e.g. "KPDX → KSEA"
    originIcao: text('origin_icao').notNull(),
    originName: text('origin_name'),
    destIcao: text('dest_icao').notNull(),
    destName: text('dest_name'),
    aircraftTitle: text('aircraft_title'), // SimConnect TITLE, e.g. "Cessna 172 Skyhawk"
    aircraftIcao: text('aircraft_icao'), // e.g. "C172" (from SimBrief when matched)
    departureTs: integer('departure_ts').notNull(), // unix seconds, wheels-up
    arrivalTs: integer('arrival_ts').notNull(), // unix seconds, wheels-down
    durationSec: integer('duration_sec').notNull(),
    distanceNm: integer('distance_nm'), // great-circle track distance, rounded
    maxAltitudeFt: integer('max_altitude_ft'),
    landingRateFpm: integer('landing_rate_fpm'), // hardest touchdown of the landing (negative = descending)
    bounces: integer('bounces'), // touchdowns beyond the first; null on recordings that predate it
    routeString: text('route_string'), // SimBrief route, when a plan matched
    track: text('track', { mode: 'json' }).$type<FlightTrackPoint[]>(),
    channels: text('channels', { mode: 'json' }).$type<FlightChannels>(),
    pauses: text('pauses', { mode: 'json' }).$type<FlightPause[]>(),
    photos: text('photos', { mode: 'json' }).$type<FlightPhoto[]>(),
    fuelBurnedGal: real('fuel_burned_gal'),
    maxG: real('max_g'),
    avgHeadwindKt: integer('avg_headwind_kt'), // signed; positive = headwind
    avgFuelFlowGph: real('avg_fuel_flow_gph'), // airborne burn / flight time
    nmPerGal: real('nm_per_gal'), // track distance / airborne burn
    fuelPhases: text('fuel_phases', { mode: 'json' }).$type<FlightFuelPhases>(),
    // Airborne time minus still-air time for the same ground track (from
    // per-second GS/TAS); positive = the wind cost you time.
    windCostSec: integer('wind_cost_sec'),
    // Every landing of the flight in order, touch-and-gos first and the full
    // stop last (see FlightLanding); null on flights recorded before
    // 2026-09-14.
    landings: text('landings', { mode: 'json' }).$type<FlightLanding[]>(),
    screenshotUrl: text('screenshot_url'), // R2-hosted hero image, admin-uploaded
    // Challenge membership: `trip` is a slug shared by every leg of a challenge
    // ('mlb-ballparks'); `tripStop` is free text naming the goal this leg's
    // arrival reached ("Seattle Mariners"). Admin-entered on the card; fuel-stop
    // legs have a trip but no stop.
    trip: text('trip'),
    tripStop: text('trip_stop')
  },
  (table) => ({
    idxActivityId: index('idx_flight_activity_id').on(table.activityId),
    idxTrip: index('idx_flight_trip').on(table.trip)
  })
);

export type SelectActivityFlight = typeof activityFlightTable.$inferSelect;
export type InsertActivityFlight = typeof activityFlightTable.$inferInsert;

// OpenGraph Cache
export const ogCacheTable = sqliteTable(
  'og_cache',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    url: text('url').notNull().unique(),
    title: text('title'),
    description: text('description'),
    image: text('image'),
    siteName: text('site_name'),
    fetchedAt: integer('fetched_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(strftime('%s', 'now'))`)
  },
  (table) => {
    return {
      idxUrl: index('idx_og_cache_url').on(table.url)
    };
  }
);

export type SelectOgCache = typeof ogCacheTable.$inferSelect;
export type InsertOgCache = typeof ogCacheTable.$inferInsert;
