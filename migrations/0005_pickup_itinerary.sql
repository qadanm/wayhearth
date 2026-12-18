ALTER TABLE trip_stops ADD COLUMN include_trip INTEGER NOT NULL DEFAULT 0 CHECK (include_trip IN (0, 1));
