CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS course_materials (
  id TEXT PRIMARY KEY, course_id TEXT REFERENCES courses ON DELETE SET NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS library_settings (
  id INTEGER PRIMARY KEY CHECK (id=1), directory TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS course_folders (
  course_id TEXT PRIMARY KEY REFERENCES courses ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE, library_root TEXT NOT NULL, path TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chapters (
  id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, sort_order INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY, course_id TEXT REFERENCES courses ON DELETE SET NULL,
  chapter_id TEXT REFERENCES chapters ON DELETE SET NULL,
  section_id TEXT REFERENCES sections ON DELETE SET NULL, title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, sync_strategy TEXT NOT NULL DEFAULT 'clean'
    CHECK(sync_strategy IN ('clean','implicit_patch','clean_reseed')),
  last_edit_diff_json TEXT, chatgpt_conv_id TEXT, gemini_conv_id TEXT, claude_conv_id TEXT,
  deepseek_conv_id TEXT, doubao_conv_id TEXT, qianwen_conv_id TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS web_history (
  provider TEXT NOT NULL, remote_id TEXT NOT NULL, thread_id TEXT NOT NULL REFERENCES threads ON DELETE CASCADE,
  turn_keys TEXT NOT NULL, auto_sync INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(provider,remote_id), UNIQUE(provider,thread_id)
);
-- A null destination is an explicit choice to keep this project's imports unfiled.
CREATE TABLE IF NOT EXISTS chatgpt_project_courses (
  project_id TEXT PRIMARY KEY, course_id TEXT REFERENCES courses ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')), provider TEXT, model TEXT,
  raw_content TEXT NOT NULL, edited_content TEXT, included_in_context INTEGER NOT NULL DEFAULT 1,
  from_side_chat INTEGER NOT NULL DEFAULT 0, side_group_id TEXT,
  visual_widget_json TEXT, annotations_json TEXT, sort_order INTEGER NOT NULL,
  created_at INTEGER NOT NULL, UNIQUE(thread_id, sort_order)
);
CREATE TABLE IF NOT EXISTS message_figures (
  id TEXT PRIMARY KEY, message_id TEXT NOT NULL UNIQUE REFERENCES messages ON DELETE CASCADE,
  figures TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS side_context (
  thread_id TEXT PRIMARY KEY REFERENCES threads ON DELETE CASCADE,
  snapshot TEXT NOT NULL,
  provider TEXT,
  remote_id TEXT,
  side_group_id TEXT
);
CREATE TABLE IF NOT EXISTS side_chat_messages (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')), provider TEXT, model TEXT, content TEXT NOT NULL,
  quote_json TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS side_by_thread ON side_chat_messages(thread_id,created_at);

-- One searchable row per message, reusing its rowid for constant-time replacement.
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  thread_id UNINDEXED, message_id UNINDEXED, title, content, tokenize='trigram'
);
CREATE TRIGGER IF NOT EXISTS message_insert AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid,thread_id,message_id,title,content)
    SELECT new.rowid,new.thread_id,new.id,title,coalesce(new.edited_content,new.raw_content)
    FROM threads WHERE id=new.thread_id;
END;
CREATE TRIGGER IF NOT EXISTS message_update AFTER UPDATE OF edited_content,raw_content ON messages BEGIN
  UPDATE messages_fts SET content=coalesce(new.edited_content,new.raw_content) WHERE rowid=new.rowid;
END;
CREATE TRIGGER IF NOT EXISTS message_delete AFTER DELETE ON messages BEGIN
  DELETE FROM messages_fts WHERE rowid=old.rowid;
END;
CREATE TRIGGER IF NOT EXISTS thread_rename AFTER UPDATE OF title ON threads BEGIN
  UPDATE messages_fts SET title=new.title WHERE thread_id=new.id;
END;
CREATE TRIGGER IF NOT EXISTS section_delete BEFORE DELETE ON sections BEGIN
  UPDATE threads SET course_id=NULL,section_id=NULL WHERE section_id=old.id;
END;
-- Only chats placed directly under a chapter store chapter_id.
CREATE TRIGGER IF NOT EXISTS direct_chapter_delete BEFORE DELETE ON chapters BEGIN
  UPDATE threads SET course_id=NULL,chapter_id=NULL WHERE chapter_id=old.id;
END;
CREATE TRIGGER IF NOT EXISTS direct_chapter_move AFTER UPDATE OF course_id ON chapters BEGIN
  UPDATE threads SET course_id=new.course_id WHERE chapter_id=new.id;
END;
CREATE TRIGGER IF NOT EXISTS chapter_move AFTER UPDATE OF course_id ON chapters BEGIN
  UPDATE threads SET course_id=new.course_id WHERE section_id IN
    (SELECT id FROM sections WHERE chapter_id=new.id);
END;
CREATE TRIGGER IF NOT EXISTS section_move AFTER UPDATE OF chapter_id ON sections BEGIN
  UPDATE threads SET course_id=(SELECT course_id FROM chapters WHERE id=new.chapter_id)
    WHERE section_id=new.id;
END;

CREATE TABLE IF NOT EXISTS thread_organization (
  id TEXT PRIMARY KEY, changes_json TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0
);
