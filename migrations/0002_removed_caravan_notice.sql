-- Project: Caravan — one-shot calm departure notice for a member removed while away.
-- Consumed (and cleared) by GET /api/caravans/current.

ALTER TABLE users ADD COLUMN removed_caravan_name TEXT;
