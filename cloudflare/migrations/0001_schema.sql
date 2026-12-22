-- Keep each client's data in a separate D1 database.
CREATE TABLE IF NOT EXISTS services (
 id TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN(0,1)), payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE TABLE IF NOT EXISTS technicians (
 id TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN(0,1)), payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE TABLE IF NOT EXISTS settings (
 id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE TABLE IF NOT EXISTS day_rules (
 id TEXT PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('closed','hours','blocks')), payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE INDEX IF NOT EXISTS day_rules_date ON day_rules(date);
CREATE TABLE IF NOT EXISTS bookings (
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL,
 start_min INTEGER NOT NULL CHECK(start_min>=0 AND start_min<=1439),
 end_min INTEGER NOT NULL CHECK(end_min>start_min AND end_min<=1440),
 technician_id TEXT NOT NULL,
 laser INTEGER NOT NULL CHECK(laser IN(0,1)),
 status TEXT NOT NULL CHECK(status IN('pending','confirmed','completed','cancelled')),
 imported INTEGER NOT NULL DEFAULT 0 CHECK(imported IN(0,1)),
 payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE INDEX IF NOT EXISTS bookings_date_time ON bookings(date,start_min,end_min);
CREATE INDEX IF NOT EXISTS bookings_tech_date ON bookings(technician_id,date);
CREATE INDEX IF NOT EXISTS bookings_laser_date ON bookings(laser,date);
-- SQLite serializes writes. These triggers enforce BOTH shared-machine and staff
-- overlap constraints in the database, including concurrent Worker invocations.
-- Existing imported rows are allowed to retain historical overlaps. New rows
-- and rescheduled/reactivated rows are not.
CREATE TRIGGER IF NOT EXISTS no_overlap_insert BEFORE INSERT ON bookings
WHEN NEW.imported=0 AND NEW.status<>'cancelled'
BEGIN
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM bookings b WHERE b.date=NEW.date AND b.status<>'cancelled'
 AND b.start_min<NEW.end_min AND NEW.start_min<b.end_min
 AND (b.technician_id=NEW.technician_id OR (NEW.laser=1 AND b.laser=1))
 ) THEN RAISE(ABORT,'appointment_overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS no_overlap_update BEFORE UPDATE ON bookings
WHEN NEW.status<>'cancelled' AND (
 OLD.date<>NEW.date OR OLD.start_min<>NEW.start_min OR OLD.end_min<>NEW.end_min
 OR OLD.technician_id<>NEW.technician_id OR OLD.laser<>NEW.laser OR OLD.status='cancelled'
 )
BEGIN
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM bookings b WHERE b.id<>OLD.id AND b.date=NEW.date AND b.status<>'cancelled'
 AND b.start_min<NEW.end_min AND NEW.start_min<b.end_min
 AND (b.technician_id=NEW.technician_id OR (NEW.laser=1 AND b.laser=1))
 ) THEN RAISE(ABORT,'appointment_overlap') END;
END;
CREATE TABLE IF NOT EXISTS auth_attempts (
 bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
);
