CREATE TABLE trip_stops (
  id TEXT PRIMARY KEY CHECK (length(id) = 36),
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (json_valid(title) AND json_type(title) = 'object'),
  item_ids TEXT NOT NULL CHECK (json_valid(item_ids) AND json_type(item_ids) = 'array'),
  modified_at TEXT NOT NULL
) STRICT;

CREATE INDEX trip_stops_by_trip ON trip_stops(trip_id);

ALTER TABLE audience_links ADD COLUMN stop_id TEXT REFERENCES trip_stops(id) ON DELETE CASCADE;

CREATE TABLE trip_replies (
  link_digest TEXT NOT NULL REFERENCES audience_links(digest) ON DELETE CASCADE,
  participant TEXT NOT NULL CHECK (length(participant) = 64),
  public_id TEXT NOT NULL REFERENCES item_versions(public_id) ON DELETE CASCADE,
  revision TEXT NOT NULL CHECK (length(revision) = 64),
  choice TEXT NOT NULL CHECK (choice IN ('going','maybe','declined')),
  display_name TEXT CHECK (length(display_name) BETWEEN 1 AND 60),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (link_digest, participant, public_id)
) STRICT;

CREATE INDEX trip_replies_by_item ON trip_replies(public_id);

CREATE TABLE trip_time_proposals (
  id TEXT PRIMARY KEY CHECK (length(id) = 36),
  link_digest TEXT NOT NULL REFERENCES audience_links(digest) ON DELETE CASCADE,
  participant TEXT NOT NULL CHECK (length(participant) = 64),
  public_id TEXT NOT NULL REFERENCES item_versions(public_id) ON DELETE CASCADE,
  revision TEXT NOT NULL CHECK (length(revision) = 64),
  proposed_start TEXT NOT NULL,
  display_name TEXT CHECK (length(display_name) BETWEEN 1 AND 60),
  created_at TEXT NOT NULL,
  closed_at TEXT,
  UNIQUE (link_digest, participant, public_id, revision, proposed_start)
) STRICT;

CREATE INDEX trip_time_proposals_by_link ON trip_time_proposals(link_digest);
