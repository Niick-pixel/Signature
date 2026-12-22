import path from 'node:path';

/**
 * Everything Signature owns lives under one directory. Back it up and you have
 * backed up the entire journal.
 *
 * Where that directory is depends on how the app was started:
 *
 *   - from source (`npm run desktop`, `npm run dev`) it is ./data
 *   - from a packaged build the Electron shell passes SIGNATURE_DATA_DIR, which
 *     points beside the executable — so a portable copy on a USB stick carries
 *     its own journal and writes nothing to the host machine.
 *
 * process.cwd() is not trustworthy in a packaged app, which is why this is
 * handed in rather than inferred.
 */
// turbopackIgnore: a run-time folder, not source — without it the bundler
// treats every file read under it as "could be anything" and traces the whole
// project into the server build.
export const DATA_DIR = process.env.SIGNATURE_DATA_DIR
  ? path.resolve(/* turbopackIgnore: true */ process.env.SIGNATURE_DATA_DIR)
  : path.join(/* turbopackIgnore: true */ process.cwd(), 'data');

export const DB_PATH = path.join(DATA_DIR, 'journal.db');
export const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
/**
 * Small copies of the screenshots for the trade cards — derived, safe to
 * delete. The desktop app puts them outside the journal when the journal is
 * in a synced folder (OneDrive and the like): a cache that the sync client
 * uploads, locks and sometimes evicts is a cache that stalls every card.
 */
export const THUMBS_DIR = process.env.SIGNATURE_CACHE_DIR
  ? path.join(/* turbopackIgnore: true */ path.resolve(process.env.SIGNATURE_CACHE_DIR), 'thumbs')
  : path.join(DATA_DIR, 'thumbs');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
/** Your own backgrounds (Settings → Personalization): furniture, like the preferences — not in the backup. */
export const BACKGROUNDS_DIR = path.join(DATA_DIR, 'backgrounds');
/** Pictures for share cards only, apart from the app's own backgrounds. Kept in the data folder, never sent anywhere. */
export const SHARE_PICTURES_DIR = path.join(DATA_DIR, 'share-pictures');

/**
 * Migration files ship as .sql on disk, so their location has the same problem.
 */
export const MIGRATIONS_DIR = process.env.SIGNATURE_MIGRATIONS_DIR
  ? path.resolve(process.env.SIGNATURE_MIGRATIONS_DIR)
  : path.join(process.cwd(), 'db', 'migrations');
