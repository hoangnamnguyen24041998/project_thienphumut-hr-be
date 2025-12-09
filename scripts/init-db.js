#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

// absolute path to schema.sql
const SQL_PATH = path.resolve(__dirname, "../src/database/schema.sql");

(async () => {
  try {
    if (!fs.existsSync(SQL_PATH)) {
      throw new Error("schema.sql not found: " + SQL_PATH);
    }

    const sql = fs.readFileSync(SQL_PATH).toString();

    // values from cPanel ENV
    const {
      DB_HOST = "localhost",
      DB_PORT = 3306,
      DB_USER,
      DB_PASSWORD,
      DB_DATABASE,
    } = process.env;

    if (!DB_USER || !DB_DATABASE) {
      throw new Error(
        "Missing database ENV. Please set DB_USER & DB_DATABASE in cPanel Node environment variables"
      );
    }

    console.log("Using:");
    console.log(" host:", DB_HOST);
    console.log(" port:", DB_PORT);
    console.log(" user:", DB_USER);
    console.log(" database:", DB_DATABASE);

    const db = await mysql.createConnection({
      host: DB_HOST,
      port: DB_PORT,
      user: DB_USER,
      password: DB_PASSWORD || "",
      multipleStatements: true,
    });

    await db.query(`CREATE DATABASE IF NOT EXISTS \`${DB_DATABASE}\``);
    await db.query(`USE \`${DB_DATABASE}\``);

    console.log("Importing schema...");
    await db.query(sql);

    await db.end();

    console.log("Database initialized successfully 🎉");
  } catch (err) {
    console.error("Error:", err.message);
    process.exit(1);
  }
})();
