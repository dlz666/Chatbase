import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';

test('upgrading a legacy history preserves its thread, keys, opt-out and project course', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chatbase-history-'));
  const path = join(dir, 'old.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new Database(path);
  try {
    old.exec(readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8'));
    old.exec("DROP TABLE web_history");
    old.exec("CREATE TABLE chatgpt_history (remote_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL UNIQUE REFERENCES threads ON DELETE CASCADE, turn_keys TEXT NOT NULL, auto_sync INTEGER NOT NULL DEFAULT 1)");
    old.exec("INSERT INTO courses(id,title,sort_order,created_at) VALUES ('course','ADS',0,0)");
    old.exec("INSERT INTO threads(id,course_id,title,chatgpt_conv_id,created_at,updated_at) VALUES ('t','course','原有对话','same',0,0)");
    old.exec("INSERT INTO chatgpt_project_courses VALUES ('project','course')");
    old.prepare('INSERT INTO chatgpt_history VALUES (?,?,?,?)').run('same', 't', '["turn"]', 0);
  } finally { old.close(); }
  process.env.CHATBASE_DB = path;
  const { db } = await import('../src/db.ts');
  const sqlite = db.$client;
  try {
    assert.deepEqual(sqlite.prepare('SELECT * FROM web_history').all(), [
      { provider: 'chatgpt-web', thread_id: 't', remote_id: 'same', turn_keys: '["turn"]', auto_sync: 0 },
    ]);
    assert.equal(sqlite.prepare('SELECT course_id FROM chatgpt_project_courses').pluck().get(), 'course');
    sqlite.exec("INSERT INTO web_history VALUES ('gemini-web','same','t','[]',1)");
    sqlite.exec("DELETE FROM threads WHERE id='t'");
    assert.equal(sqlite.prepare('SELECT count(*) FROM web_history').pluck().get(), 0);
  } finally { sqlite.close(); }
});
