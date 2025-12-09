const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config();

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || 3306;
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_DATABASE = process.env.DB_DATABASE || 'peoplehub_hr';

const seedDir = process.cwd();

async function seedDatabase() {
  console.log('🌱 Starting database seeding...');

  // Create a pool with multipleStatements enabled so SQL files with many statements work
  const pool = mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_DATABASE,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    multipleStatements: true,
  });

  const conn = await pool.getConnection();

  try {
    // Determine seed files: seed-part-*.sql in numeric order, plus custom-seed.sql if present
    const files = fs.readdirSync(seedDir)
      .filter(f => /^seed-part-\d+-.*\.sql$/.test(f))
      .sort((a, b) => {
        const na = a.match(/^seed-part-(\d+)-/)[1];
        const nb = b.match(/^seed-part-(\d+)-/)[1];
        return Number(na) - Number(nb);
      });

    if (fs.existsSync(path.join(seedDir, 'custom-seed.sql'))) {
      files.push('custom-seed.sql');
    }

    if (files.length === 0) {
      console.log('No seed files found. Nothing to do.');
      return process.exit(0);
    }

    for (const file of files) {
      const filePath = path.join(seedDir, file);
      console.log('Importing', filePath);
      const sql = fs.readFileSync(filePath, 'utf8');
      // execute the SQL file content
      try {
        await conn.query(sql);
        console.log('Imported', file);
      } catch (err) {
        // If the file tries to insert duplicates (common when re-running seeds),
        // log a warning and continue with the next file instead of failing hard.
        if (err && err.code === 'ER_DUP_ENTRY') {
          console.warn(`Warning: duplicate entry while importing ${file}: ${err.message}. Continuing...`);
          continue;
        }
        throw err;
      }
    }

    console.log('Seeded successfully ✨');
    process.exit(0);
  } catch (err) {
    console.error('Seeding failed:', err);
    process.exit(1);
  } finally {
    try { conn.release(); } catch (e) { }
    try { await pool.end(); } catch (e) { }
  }
}

seedDatabase();
