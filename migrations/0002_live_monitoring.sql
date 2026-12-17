CREATE TABLE live_provider_state (
  provider TEXT PRIMARY KEY,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_until INTEGER NOT NULL DEFAULT 0,
  latest_error TEXT,
  changed_at INTEGER NOT NULL
);

CREATE TABLE live_tasks (
  task_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  due_at INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER,
  latest_error TEXT
);

CREATE TABLE live_attempts (
  lease_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0)
);

CREATE INDEX live_attempts_provider_date ON live_attempts(provider, started_at);

CREATE TABLE live_observations (
  task_key TEXT NOT NULL REFERENCES live_tasks(task_key) ON DELETE CASCADE,
  changed_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(task_key, changed_at)
);
