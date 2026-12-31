import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationSql = fs.readFileSync(
  path.join(__dirname, '../migrations/001_init.sql'),
  'utf8'
);

describe('001_init.sql schema invariants', () => {
  it('never uses floating point SQL types', () => {
    const sqlWithoutComments = migrationSql.replace(/--.*$/gm, '');
    expect(sqlWithoutComments).not.toMatch(/\b(FLOAT|DOUBLE|REAL)\b|\bNUMERIC\s*\(\s*\d+\s*,\s*[1-9]/i);
  });

  it('defines all required tables', () => {
    for (const table of [
      'users',
      'wallets',
      'stocks',
      'candles',
      'watchlists',
      'watchlist_items',
      'orders',
      'holdings',
      'trades',
      'ledger_entries',
    ]) {
      expect(migrationSql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
    }
  });

  it('enforces optimistic concurrency version columns, idempotency, and constraints', () => {
    expect(migrationSql).toMatch(/available_paise\s+BIGINT\s+NOT NULL\s+DEFAULT\s+10000000/);
    expect(migrationSql).toMatch(/wallets_available_non_negative/);
    expect(migrationSql).toMatch(/wallets_blocked_non_negative/);
    expect(migrationSql).toMatch(/holdings_blocked_lte_quantity/);
    expect(migrationSql).toMatch(/idx_orders_user_idempotency/);
    expect(migrationSql).toMatch(/idx_ledger_unique_order_fill/);
    expect(migrationSql).toMatch(/trg_orders_terminal_immutable/);
    expect(migrationSql).toMatch(/trg_ledger_no_update_delete/);
  });
});
