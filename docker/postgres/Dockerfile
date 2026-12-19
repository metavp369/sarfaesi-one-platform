# PostgreSQL 16 + PostGIS 3.5 + pgvector, matching what RDS for PostgreSQL offers.
FROM postgis/postgis:18-3.7
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-16-pgvector \
 && rm -rf /var/lib/apt/lists/*
COPY initdb/ /docker-entrypoint-initdb.d/
