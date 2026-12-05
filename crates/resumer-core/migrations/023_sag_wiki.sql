-- SAG-Wiki 原生索引层：本地挂载文件夹 + 原文文档元数据 + 带标题路径与行号位置的原文段落 + FTS5 全文检索。
-- 索引阶段零 LLM 调用、零向量嵌入；原文件保留在用户本地路径，修改后按 mtime/size 增量更新。

CREATE TABLE IF NOT EXISTS sag_folders (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    last_indexed_at INTEGER NOT NULL DEFAULT 0,
    doc_count INTEGER NOT NULL DEFAULT 0,
    passage_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS sag_documents (
    id TEXT PRIMARY KEY,
    folder_id TEXT NOT NULL REFERENCES sag_folders(id) ON DELETE CASCADE,
    rel_path TEXT NOT NULL,
    abs_path TEXT NOT NULL,
    title TEXT NOT NULL,
    ext TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    mtime_secs INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL DEFAULT '',
    char_count INTEGER NOT NULL DEFAULT 0,
    line_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ready',
    error TEXT NOT NULL DEFAULT '',
    indexed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(folder_id, rel_path)
);

CREATE INDEX IF NOT EXISTS idx_sag_documents_folder ON sag_documents(folder_id, rel_path);

CREATE TABLE IF NOT EXISTS sag_passages (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL REFERENCES sag_documents(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    heading_path TEXT NOT NULL DEFAULT '',
    line_start INTEGER NOT NULL DEFAULT 1,
    line_end INTEGER NOT NULL DEFAULT 1,
    char_start INTEGER NOT NULL DEFAULT 0,
    char_end INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sag_passages_doc_seq ON sag_passages(doc_id, seq);

CREATE VIRTUAL TABLE IF NOT EXISTS sag_passages_fts USING fts5(
    passage_id UNINDEXED,
    doc_id UNINDEXED,
    doc_title,
    heading_path,
    content,
    cjk_tokens
);
