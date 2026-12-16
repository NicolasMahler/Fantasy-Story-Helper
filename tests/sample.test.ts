import { describe, it, expect, vi } from 'vitest';
import { openNodeDb } from './helpers/nodeDb';
import { migrate } from '../src/db/migrations';
import { api } from '../src/db/api';
import { storyCompare } from '../src/lib/timelineLayout';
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

    // Story order: events sharing a year follow their hand-set order, not the alphabet,
    // and Book 1's ending comes before Book 2, which opens after it.
    const story = [...api.getTimeline(db, id).events].sort(storyCompare);
    const named = (year: number) => story.filter((e) => e.effectiveKey === year).map((e) => e.name);
    expect(named(1163)).toEqual(['Siege of Pale', 'Death and Return of Paran', 'Death of Hairlock']);
    const y1164 = story.filter((e) => e.effectiveKey === 1164);
    const lastBook1 = y1164.map((e) => e.bookNumber).lastIndexOf(1);
    const firstBook2 = y1164.map((e) => e.bookNumber).indexOf(2);
    expect(lastBook1).toBeLessThan(firstBook2);
    expect(named(1164).slice(0, 2)).toEqual(['Infiltration of Darujhistan', 'Fête of Gedderone']);
    expect(named(1164).at(-1)).toBe("Rebirth of Sha'ik");
  });
});
