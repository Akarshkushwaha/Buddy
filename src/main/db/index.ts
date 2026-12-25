import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/**
 * Column names match the field names in src/shared/types.ts. Append new steps; never edit old ones.
 * AUTOINCREMENT never gives a deleted row's id to a new one, so a late Undo cannot hit something else.
 */
const migrations = [
  `
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    goal TEXT NOT NULL,
    status TEXT NOT NULL,
    deadline TEXT,
    repoPath TEXT,
    color INTEGER NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE TABLE gitStates (
    projectId INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    branch TEXT,
    lastCommitAt INTEGER,
    lastCommitMessage TEXT,
    commits7d INTEGER NOT NULL,
    uncommitted INTEGER NOT NULL,
    scannedAt INTEGER NOT NULL,
    error TEXT
  );
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    notes TEXT NOT NULL,
    status TEXT NOT NULL,
    priority TEXT NOT NULL,
    dueDate TEXT,
    dueTime TEXT,
    estimateMin INTEGER,
    projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    remindAt INTEGER,
    remindedAt INTEGER,
    repeat TEXT,
    spawnedFrom INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    startedAt INTEGER,
    completedAt INTEGER,
    -- The day the task was moved away from, so that day's plan leaves it alone.
    notOn TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE INDEX tasksByStatus ON tasks(status, dueDate);
  CREATE INDEX tasksByProject ON tasks(projectId);
  CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    blocks TEXT NOT NULL,
    markdown TEXT NOT NULL,
    projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    pinned INTEGER NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE TABLE memories (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, createdAt INTEGER NOT NULL);
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    actions TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE plans (day TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE spans (
    id INTEGER PRIMARY KEY,
    app TEXT NOT NULL,
    title TEXT NOT NULL,
    projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    startedAt INTEGER NOT NULL,
    endedAt INTEGER NOT NULL
  );
  CREATE INDEX spansByTime ON spans(startedAt);
  CREATE INDEX spansByProject ON spans(projectId, endedAt);
  CREATE TABLE dictations (
    id INTEGER PRIMARY KEY,
    raw TEXT NOT NULL,
    text TEXT NOT NULL,
    app TEXT,
    seconds REAL NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE sent (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
  `,
]

let database: DatabaseSync | null = null

/** Opens the database file, creating and upgrading it as needed. Tests pass ':memory:'. */
export function openDb(file: string): void {
  closeDb()
  const opened = new DatabaseSync(file)
  opened.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const { user_version: version } = opened.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = version; v < migrations.length; v++) {
    opened.exec(`BEGIN; ${migrations[v]} PRAGMA user_version = ${v + 1}; COMMIT;`)
  }
  database = opened
}

export function closeDb(): void {
  database?.close()
  database = null
}

function db(): DatabaseSync {
  if (!database) throw new Error('The database is not open.')
  return database
}

export const all = <T>(sql: string, ...params: SQLInputValue[]): T[] =>
  (db().prepare(sql).all(...params) as T[]).map((row) => ({ ...row }))

export function one<T>(sql: string, ...params: SQLInputValue[]): T | null {
  const row = db().prepare(sql).get(...params) as T | undefined
  return row ? { ...row } : null
}

export const run = (sql: string, ...params: SQLInputValue[]): number =>
  Number(db().prepare(sql).run(...params).changes)

type Row = Record<string, SQLInputValue | undefined>

/** Inserts the defined fields and returns the new row's id. */
export function insert(table: string, row: Row): number {
  const fields = Object.entries(row).filter(([, value]) => value !== undefined) as [string, SQLInputValue][]
  const names = fields.map(([name]) => name).join(', ')
  const marks = fields.map(() => '?').join(', ')
  const result = db()
    .prepare(`INSERT INTO ${table} (${names}) VALUES (${marks})`)
    .run(...fields.map(([, value]) => value))
  return Number(result.lastInsertRowid)
}

/** Writes the defined fields of one row. */
export function update(table: string, id: number, row: Row): void {
  const fields = Object.entries(row).filter(([, value]) => value !== undefined) as [string, SQLInputValue][]
  if (fields.length === 0) return
  const sets = fields.map(([name]) => `${name} = ?`).join(', ')
  run(`UPDATE ${table} SET ${sets} WHERE id = ?`, ...fields.map(([, value]) => value), id)
}

/** Runs the work as one unit: all of it is saved, or none. Safe to nest. */
export function transaction<T>(work: () => T): T {
  if (db().isTransaction) return work()
  db().exec('BEGIN')
  try {
    const result = work()
    db().exec('COMMIT')
    return result
  } catch (error) {
    db().exec('ROLLBACK')
    throw error
  }
}
