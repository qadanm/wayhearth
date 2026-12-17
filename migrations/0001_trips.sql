CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  canonical TEXT NOT NULL CHECK (json_valid(canonical)),
  monitoring_start TEXT NOT NULL,
  monitoring_end TEXT NOT NULL,
  modified_at TEXT NOT NULL
) STRICT;
CREATE INDEX trips_monitoring_window ON trips(monitoring_end, monitoring_start);

CREATE TABLE trip_plan_changes (
  id INTEGER PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  canonical TEXT NOT NULL CHECK (json_valid(canonical)),
  recorded_at TEXT NOT NULL
) STRICT;

CREATE TABLE item_versions (
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  public_id TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL CHECK (json_valid(content)),
  sequence INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, item_id)
) STRICT;

CREATE TABLE audience_links (
  digest TEXT PRIMARY KEY CHECK (length(digest) = 64),
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('mom','sister','friends','traveler','self')),
  label TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  disabled_at TEXT,
  CHECK (expires_at > created_at)
) STRICT;
CREATE INDEX audience_links_by_trip ON audience_links(trip_id);

CREATE TABLE manual_milestone_history (
  version INTEGER PRIMARY KEY,
  trip_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  actual_at TEXT,
  recorded_at TEXT NOT NULL,
  FOREIGN KEY (trip_id, item_id) REFERENCES item_versions(trip_id, item_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX latest_manual_milestone ON manual_milestone_history(trip_id, item_id, version DESC);

CREATE TRIGGER record_original_plan AFTER INSERT ON trips BEGIN
  INSERT INTO trip_plan_changes(trip_id, canonical, recorded_at) VALUES (new.id, new.canonical, new.modified_at);
END;
CREATE TRIGGER record_plan_change AFTER UPDATE OF canonical ON trips WHEN old.canonical <> new.canonical BEGIN
  INSERT INTO trip_plan_changes(trip_id, canonical, recorded_at) VALUES (new.id, new.canonical, new.modified_at);
END;

CREATE VIEW plan_import AS SELECT id, canonical, monitoring_start, monitoring_end, modified_at, json_array() AS item_rows FROM trips WHERE 0;
CREATE TRIGGER import_plan INSTEAD OF INSERT ON plan_import BEGIN
  INSERT INTO trips(id, canonical, monitoring_start, monitoring_end, modified_at)
  VALUES (new.id, new.canonical, new.monitoring_start, new.monitoring_end, new.modified_at)
  ON CONFLICT(id) DO UPDATE SET canonical=excluded.canonical, monitoring_start=excluded.monitoring_start,
    monitoring_end=excluded.monitoring_end, modified_at=excluded.modified_at
  WHERE canonical <> excluded.canonical;
  INSERT INTO item_versions(trip_id, item_id, public_id, content, created_at, modified_at)
  SELECT new.id, json_extract(value, '$.id'), json_extract(value, '$.publicId'), json_extract(value, '$.content'),
    new.modified_at, new.modified_at FROM json_each(new.item_rows) WHERE 1
  ON CONFLICT(trip_id, item_id) DO UPDATE SET content=excluded.content, modified_at=excluded.modified_at, sequence=sequence+1
  WHERE content <> excluded.content;
END;
