const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = process.env.DATABASE_URL
  ? mysql.createPool({
    uri: process.env.DATABASE_URL, // if you use a full connection string
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
    connectionLimit: 10,
    connectTimeout: 2000,
  })
  : mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    port: process.env.DB_PORT || 3306,
    connectionLimit: 10,
    connectTimeout: 2000,
  });

const testConnection = async () => {
  try {
    const conn = await pool.getConnection();
    await conn.ping(); // simple check
    conn.release();
    return true;
  } catch (err) {
    console.error('MySQL connection failed:', err.message);
    return false;
  }
};

module.exports = { pool, testConnection };
