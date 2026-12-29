import { DatabaseSync } from 'node:sqlite';
import type { LinkAddress, LinkKind } from './urls.ts';

/** pending: metadata is being retrieved. ready: it is stored. failed: it couldn't be retrieved. */
export type LinkStatus = 'pending' | 'ready' | 'failed';

export interface Link {
  id: number;
  url: string;
  kind: LinkKind;
  status: LinkStatus;
  /** Until the status is ready, the title and description are the ones given when it was saved, if any. */
  title: string | null;
  description: string | null;
  category: string | null;
  /** Why the metadata is missing, when status is failed. */
  error: string | null;
  createdAt: string;
}

/**
 * Each entry upgrades the database by one version. Released entries must never change: to alter
 * the structure, add a new entry at the end.
 */
const migrations = [
  `CREATE TABLE links (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     url TEXT NOT NULL,
     key TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending',
     title TEXT,
     description TEXT,
     error TEXT,
     created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   ) STRICT`,
  'ALTER TABLE links ADD COLUMN category TEXT COLLATE NOCASE',
];

const columns = 'id, url, kind, status, title, description, category, error, created_at AS createdAt';

/** What is already known about a link when it is saved. */
export type LinkDetails = Partial<Pick<Link, 'title' | 'description' | 'category'>>;

export type Store = ReturnType<typeof openStore>;

export function openStore(path: string) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000');
  try {
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }

  const rows = (sql: string, ...values: (string | number)[]) =>
    db.prepare(sql).all(...values) as unknown as Link[];

  /** Keeps "development" and "Development" one category, spelled the way it was first written. */
  const spelling = (category: string | null) =>
    rows(`SELECT ${columns} FROM links WHERE category = ? ORDER BY id LIMIT 1`, category ?? '')[0]?.category ?? category;

  return {
    list: () => rows(`SELECT ${columns} FROM links ORDER BY id DESC`),
    /** The links that say enough about themselves to be found. */
    listSearchable: () => rows(`SELECT ${columns} FROM links WHERE title IS NOT NULL ORDER BY id`),
    listUndescribed: () => rows(`SELECT ${columns} FROM links WHERE status <> 'ready' ORDER BY id`),
    get: (id: number) => rows(`SELECT ${columns} FROM links WHERE id = ?`, id)[0],

    /** Saves a link, or returns the existing one untouched when it is already saved. */
    add(
      { url, key, kind }: LinkAddress,
      { title = null, description = null, category = null }: LinkDetails = {},
    ): { link: Link; created: boolean } {
      const { changes } = db
        .prepare(
          `INSERT INTO links (url, key, kind, title, description, category) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (key) DO NOTHING`,
        )
        .run(url, key, kind, title, description, spelling(category));
      const link = rows(`SELECT ${columns} FROM links WHERE key = ?`, key)[0]!;
      return { link, created: changes > 0 };
    },

    setCategory(id: number, category: string | null) {
      db.prepare('UPDATE links SET category = ? WHERE id = ?').run(spelling(category), id);
    },

    setPending(id: number) {
      db.prepare(`UPDATE links SET status = 'pending', error = NULL WHERE id = ?`).run(id);
    },

    setReady(id: number, title: string, description: string) {
      db.prepare(
        `UPDATE links SET status = 'ready', title = ?, description = ?, error = NULL WHERE id = ?`,
      ).run(title, description, id);
    },

    setFailed(id: number, error: string) {
      db.prepare(`UPDATE links SET status = 'failed', error = ? WHERE id = ?`).run(error, id);
    },

    close: () => db.close(),
  };
}

function migrate(db: DatabaseSync) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };
  if (version > migrations.length) {
    throw new Error(
      `The database is from a newer version of Smart Bookmarks (${version}, this one knows ${migrations.length}). Update the app.`,
    );
  }
  for (let next = version; next < migrations.length; next++) {
    db.exec(`BEGIN; ${migrations[next]}; PRAGMA user_version = ${next + 1}; COMMIT`);
  }
}
