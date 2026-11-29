-- RLS dédié aux tables Better Auth définies dans src/db/schema.ts.
-- Idempotent : ALTER TABLE IF EXISTS peut être rejoué sans recréer les tables.
-- Aucune politique n'est créée : l'accès public reste bloqué, le serveur Drizzle utilise DATABASE_URL.

ALTER TABLE IF EXISTS "user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "verification" ENABLE ROW LEVEL SECURITY;
