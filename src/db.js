
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
dotenv.config();

export const db = new Database(process.env.DB_PATH || './data/gems.db');
db.pragma('journal_mode = WAL');

export async function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      user_id TEXT PRIMARY KEY,
      gems INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS purchases (
      purchase_id INTEGER PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function creditGems(user_id, amount) {
  const upsert = db.prepare(`
    INSERT INTO accounts (user_id, gems) VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET gems = gems + excluded.gems
  `);
  upsert.run(user_id, amount);
  db.prepare('INSERT INTO ledger (user_id, delta, reason) VALUES (?,?,?)').run(user_id, amount, 'credit');
}

export function spendGems(user_id, amount, reason='spend') {
  const row = db.prepare('SELECT gems FROM accounts WHERE user_id = ?').get(user_id);
  const balance = row ? row.gems : 0;
  if (balance < amount) throw new Error('Insufficient gems');
  db.prepare('UPDATE accounts SET gems = gems - ? WHERE user_id = ?').run(amount, user_id);
  db.prepare('INSERT INTO ledger (user_id, delta, reason) VALUES (?,?,?)').run(user_id, -amount, reason);
  const res = db.prepare('SELECT gems FROM accounts WHERE user_id = ?').get(user_id);
  return res.gems;
}

export function getBalance(user_id) {
  const row = db.prepare('SELECT gems FROM accounts WHERE user_id = ?').get(user_id);
  return row ? row.gems : 0;
}

export function recordPurchase(purchase_id) {
  try {
    const stmt = db.prepare('INSERT INTO purchases (purchase_id) VALUES (?)');
    stmt.run(purchase_id);
    return true;
  } catch (e) {
    if (String(e).includes('UNIQUE')) return false;
    else throw e;
  }
}
