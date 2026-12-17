-- A project tracks a website ('web') or an app ('app'). Apps have no domain; `domain` holds their bundle id, if given.
ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'web';
