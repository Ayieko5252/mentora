// Netlify Database and the Neon/Netlify Postgres extension inject the connection
// string as NETLIFY_DATABASE_URL / NETLIFY_DB_URL. Prisma's datasource reads
// DATABASE_URL, so bridge them here. Imported for its side effect before the
// Prisma client is constructed (see netlify-handler.js import order).
if (!process.env.DATABASE_URL) {
  const injected = process.env.NETLIFY_DATABASE_URL || process.env.NETLIFY_DB_URL;
  if (injected) process.env.DATABASE_URL = injected;
}
