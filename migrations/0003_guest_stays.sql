CREATE TABLE home_profiles (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL CHECK (json_valid(content)),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE stays (
  id TEXT PRIMARY KEY,
  home_profile_id TEXT REFERENCES home_profiles(id) ON DELETE SET NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  updated_at TEXT NOT NULL,
  archived_at TEXT
) STRICT;

CREATE TABLE stay_memberships (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  preference_key TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL CHECK (json_valid(content)),
  updated_at TEXT NOT NULL,
  UNIQUE(stay_id, id)
) STRICT;

CREATE TABLE stay_trip_links (
  membership_id TEXT NOT NULL REFERENCES stay_memberships(id) ON DELETE CASCADE,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('mom','sister','friends','traveler','self')),
  public_key TEXT NOT NULL UNIQUE,
  priority INTEGER NOT NULL,
  PRIMARY KEY (membership_id, trip_id)
) STRICT;

CREATE TABLE stay_links (
  digest TEXT PRIMARY KEY CHECK (length(digest) = 64),
  membership_id TEXT NOT NULL REFERENCES stay_memberships(id) ON DELETE CASCADE,
  legacy_digest TEXT UNIQUE REFERENCES audience_links(digest) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  disabled_at TEXT,
  CHECK (legacy_digest IS NULL OR legacy_digest = digest),
  CHECK (expires_at > created_at)
) STRICT;
CREATE INDEX stay_links_membership ON stay_links(membership_id);

CREATE TABLE stay_events (
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  membership_id TEXT,
  public_id TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL CHECK (json_valid(content)),
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  sequence INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (stay_id, id),
  FOREIGN KEY (stay_id, membership_id) REFERENCES stay_memberships(stay_id, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX stay_events_membership ON stay_events(stay_id, membership_id);

CREATE TRIGGER authorize_stay_link BEFORE INSERT ON stay_links BEGIN
  SELECT RAISE(ABORT, 'Legacy link must match an assigned trip and audience')
  WHERE new.legacy_digest IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM audience_links a JOIN stay_trip_links t ON t.trip_id=a.trip_id AND t.role=a.role
    WHERE a.digest=new.legacy_digest AND t.membership_id=new.membership_id AND a.disabled_at IS NULL
  );
  SELECT RAISE(ABORT, 'Existing link digest requires legacy assignment')
  WHERE new.legacy_digest IS NULL AND EXISTS (SELECT 1 FROM audience_links WHERE digest=new.digest);
END;

CREATE TRIGGER revoke_legacy_stay_link AFTER UPDATE OF disabled_at ON stay_links WHEN new.disabled_at IS NOT NULL BEGIN
  UPDATE audience_links SET disabled_at=new.disabled_at WHERE digest=new.legacy_digest AND disabled_at IS NULL;
END;

CREATE VIEW stay_import AS SELECT id AS stay_id, home_profile_id, content AS stay_content,
  updated_at, '' AS member_id, '' AS preference_key, json_object() AS member_content, json_array() AS trip_rows
FROM stays WHERE 0;

CREATE TRIGGER import_stay INSTEAD OF INSERT ON stay_import BEGIN
  SELECT RAISE(ABORT, 'A membership cannot be moved to a different stay')
  WHERE EXISTS (SELECT 1 FROM stay_memberships WHERE id=new.member_id AND stay_id<>new.stay_id);
  SELECT RAISE(ABORT, 'Revoke the upgraded legacy link before removing its trip assignment')
  WHERE EXISTS (
    SELECT 1 FROM stay_links l JOIN audience_links a ON a.digest=l.legacy_digest
    WHERE l.membership_id=new.member_id AND l.disabled_at IS NULL AND a.disabled_at IS NULL AND l.expires_at>new.updated_at
    AND NOT EXISTS (SELECT 1 FROM json_each(new.trip_rows)
      WHERE json_extract(value,'$.tripId')=a.trip_id AND json_extract(value,'$.role')=a.role)
  );
  INSERT INTO stays(id,home_profile_id,content,updated_at) VALUES (new.stay_id,new.home_profile_id,new.stay_content,new.updated_at)
  ON CONFLICT(id) DO UPDATE SET home_profile_id=excluded.home_profile_id,content=excluded.content,updated_at=excluded.updated_at
  WHERE home_profile_id IS NOT excluded.home_profile_id OR content<>excluded.content;
  INSERT INTO stay_memberships(id,stay_id,preference_key,content,updated_at)
  VALUES (new.member_id,new.stay_id,new.preference_key,new.member_content,new.updated_at)
  ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at WHERE content<>excluded.content;
  INSERT INTO stay_trip_links(membership_id,trip_id,role,public_key,priority)
  SELECT new.member_id,json_extract(value,'$.tripId'),json_extract(value,'$.role'),json_extract(value,'$.key'),CAST(key AS INTEGER)
  FROM json_each(new.trip_rows) WHERE 1
  ON CONFLICT(membership_id,trip_id) DO UPDATE SET role=excluded.role,priority=excluded.priority;
  DELETE FROM stay_trip_links WHERE membership_id=new.member_id AND trip_id NOT IN (
    SELECT json_extract(value,'$.tripId') FROM json_each(new.trip_rows)
  );
END;

CREATE TRIGGER prevent_conflicting_stay_event BEFORE INSERT ON stay_events
  WHEN json_extract(new.content,'$.status')<>'cancelled' BEGIN
  SELECT RAISE(ABORT, 'The outing overlaps an existing confirmed plan for this guest')
  WHERE EXISTS (SELECT 1 FROM stay_events e WHERE e.stay_id=new.stay_id AND e.id<>new.id
    AND (e.membership_id IS NULL OR new.membership_id IS NULL OR e.membership_id=new.membership_id)
    AND json_extract(e.content,'$.status')<>'cancelled' AND e.window_start<new.window_end AND e.window_end>new.window_start);
END;

CREATE TABLE activity_observations (
  activity_id TEXT NOT NULL,
  checked_on TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (activity_id, checked_on)
) STRICT;
