import { describe, it, expect, vi } from 'vitest';
import { openNodeDb } from './helpers/nodeDb';
import { migrate } from '../src/db/migrations';
import { api } from '../src/db/api';
import type { SqlDb } from '../src/db/types';

let db: SqlDb;

// Route the sample's rpc calls straight to the data layer on an in-memory database.
vi.mock('../src/db/client', () => ({
  rpc: async (name: keyof typeof api, ...args: unknown[]) =>
    (api[name] as (db: SqlDb, ...a: unknown[]) => unknown)(db, ...args),
}));

describe('Malazan sample', () => {
  it('loads every entry, link and event without a dangling name', async () => {
    db = openNodeDb();
    migrate(db);
    const { loadMalazanSample } = await import('../src/samples/malazanSample');
    const id = await loadMalazanSample();
    const books = db.query<{ title: string }>('SELECT title FROM book WHERE series_id = ? ORDER BY number', [id]);
    expect(books.map((b) => b.title)).toEqual(['Gardens of the Moon', 'Deadhouse Gates']);
    const perBook = db.query<{ title: string; n: number }>(
      'SELECT b.title, COUNT(*) AS n FROM entity e JOIN book b ON b.id = e.first_book_id WHERE e.series_id = ? GROUP BY b.id ORDER BY b.number',
      [id],
    );
    expect(perBook.every((r) => r.n > 40)).toBe(true);
    // No unresolved {{links}} left in descriptions.
    expect(db.query("SELECT name FROM entity WHERE description LIKE '%{{%'")).toEqual([]);
    // Book 2 theories are marked settled in Book 2.
    const sha = db.query<{ title: string }>(
      "SELECT b.title FROM theory t JOIN entity e ON e.id = t.entity_id JOIN book b ON b.id = t.resolved_book_id WHERE e.name = ?",
      ["Who will be Sha'ik reborn?"],
    );
    expect(sha).toEqual([{ title: 'Deadhouse Gates' }]);
  });
});
