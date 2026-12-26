# PostgreSQL 16 + PostGIS 3 + pgvector, matching what RDS for PostgreSQL offers.
# The official image already has the PGDG apt repository configured for its Debian release.
FROM postgres:19-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-16-postgis-3 postgresql-16-pgvector \
 && rm -rf /var/lib/apt/lists/*
COPY initdb/ /docker-entrypoint-initdb.d/
