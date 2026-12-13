-- Optional semantic search storage. Run once per database, as a PostgreSQL superuser, on a server that has pgvector.
-- Deliberately not a Prisma migration: deployments without pgvector must keep migrating cleanly.
-- Everything lives in its own schema, so Prisma sees no drift. Remove with: DROP SCHEMA retrieval CASCADE;
CREATE SCHEMA IF NOT EXISTS retrieval;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA retrieval;
CREATE TABLE IF NOT EXISTS retrieval.product_embedding (
  catalogue_id text NOT NULL,
  model text NOT NULL,
  content_hash text NOT NULL,
  embedding retrieval.vector(512) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (catalogue_id, model)
);
CREATE INDEX IF NOT EXISTS product_embedding_hnsw ON retrieval.product_embedding USING hnsw (embedding retrieval.vector_cosine_ops);
-- Then grant the application role (replace q2c_app):
--   GRANT USAGE ON SCHEMA retrieval TO q2c_app;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON retrieval.product_embedding TO q2c_app;
