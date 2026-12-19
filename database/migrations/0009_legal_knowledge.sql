-- 0009 Legal knowledge base for retrieval-augmented explanations (ARCH §8.3).
-- Public legal sources only (statutes, rules, notifications, judgments).
-- Never borrower documents: those must not train or ground shared models (ARCH §19.1).
--
-- Embedding width is fixed per column. 1024 suits the common multilingual
-- embedding models; changing provider means a new column and a re-embed, which
-- the embedding_model column makes traceable.

CREATE TABLE legal.sources (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type    varchar(30)  NOT NULL CHECK (source_type IN ('statute', 'rules', 'notification', 'judgment', 'circular', 'guide')),
  title          varchar(500) NOT NULL,
  citation       varchar(300),                 -- e.g. "SARFAESI Act 2002, s.13(2)"
  court          varchar(200),
  decided_on     date,
  official_url   text,
  language       varchar(5)   NOT NULL DEFAULT 'en',
  checksum_sha256 char(64),
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE legal.chunks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id        uuid         NOT NULL REFERENCES legal.sources (id) ON DELETE CASCADE,
  chunk_index      integer      NOT NULL,
  section_ref      varchar(100),                -- e.g. "13(4)"
  content          text         NOT NULL,
  content_tsv      tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  embedding        vector(1024),
  embedding_model  varchar(100),
  created_at       timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT chunks_order_uq UNIQUE (source_id, chunk_index)
);
CREATE INDEX chunks_tsv_gin ON legal.chunks USING gin (content_tsv);
CREATE INDEX chunks_embedding_hnsw ON legal.chunks USING hnsw (embedding vector_cosine_ops);

GRANT USAGE ON SCHEMA legal TO so_app, so_readonly;
GRANT SELECT, INSERT, UPDATE ON legal.sources, legal.chunks TO so_app;
GRANT SELECT ON legal.sources, legal.chunks TO so_readonly;
