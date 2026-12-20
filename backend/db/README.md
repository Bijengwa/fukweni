# Fukweni database

PostgreSQL 16 with PostGIS, ltree, citext and pgcrypto. 86 tables in 10 Knex migrations.

- `migrations/` Knex migration files. Each one runs the matching file in `sql/` and can roll back.
- `sql/` The plain SQL, one file per group, easy to read and review.

Full design (ER diagram, every table, keys and foreign keys):
https://claude.ai/artifact/L6B2tGWE6XP56N9n8cGy3i

## Run

1. Install PostgreSQL 16 and PostGIS.
2. Create the database: `createdb fukweni`
3. In the API folder: `npm i knex pg`, then a knexfile with
   `migrations: { directory: './db/migrations' }`.
4. `npx knex migrate:latest` (build) or `npx knex migrate:rollback --all` (remove).
5. Optional check: `psql -d fukweni -f ../docs/database/agape-sample-test.sql`
   (makes an Agape tree, checks permissions and money rules, then rolls back).

## Better Auth

`users`, `sessions`, `accounts`, `verifications` and `rate_limits` are Better Auth's tables
with plural snake_case names and uuid ids. Map them in the Better Auth config
(`modelName` and `fields` for each model, and uuid id generation), and check the
mapping against the Better Auth version you install.
