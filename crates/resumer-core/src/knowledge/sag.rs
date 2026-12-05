//! 原生 Rust SAG-Wiki 引擎（参考 Zleap-AI/SAG-Wiki）：
//! - 零 LLM 调用、零向量嵌入的极速本地原文索引
//! - SQLite 记录原文标题路径（heading_path）、行号范围（line_start..=line_end）与字符偏移
//! - 查询时采用 SAG2 思路：中英双语 FTS5 + 标题路径加权 + 同文档邻接段扩展 + 跨文档桥接词二跳证据拼装
//! - 所有 AI 检索与问答均返回可精确溯源到原文行号的 EvidencePassage。

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Instant, UNIX_EPOCH};

use crate::import;

pub const BUILTIN_FOLDER_ID: &str = "builtin-vault";
const MAX_INDEX_FILE_BYTES: u64 = 20 * 1024 * 1024;
const TARGET_PASSAGE_CHARS: usize = 900;
const SUPPORTED_EXTS: &[&str] = &["md", "markdown", "txt", "pdf", "docx", "csv", "xlsx"];
const IGNORED_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    ".obsidian",
    ".trash",
    "node_modules",
    "target",
    "dist",
    "build",
    "__pycache__",
    ".venv",
    "venv",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SagFolder {
    pub id: String,
    pub path: String,
    pub name: String,
    pub is_builtin: bool,
    pub last_indexed_at: i64,
    pub doc_count: i64,
    pub passage_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SagDocument {
    pub id: String,
    pub folder_id: String,
    pub folder_name: String,
    pub rel_path: String,
    pub abs_path: String,
    pub title: String,
    pub ext: String,
    pub size_bytes: i64,
    pub mtime_secs: i64,
    pub char_count: i64,
    pub line_count: i64,
    pub status: String,
    pub error: String,
    pub indexed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidencePassage {
    pub passage_id: String,
    pub doc_id: String,
    pub folder_id: String,
    pub folder_name: String,
    pub rel_path: String,
    pub abs_path: String,
    pub title: String,
    pub heading_path: String,
    pub line_start: i64,
    pub line_end: i64,
    pub char_start: i64,
    pub char_end: i64,
    pub content: String,
    pub snippet: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub folders: usize,
    pub docs_indexed: usize,
    pub docs_skipped: usize,
    pub docs_removed: usize,
    pub passages_total: i64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PassageView {
    pub doc_id: String,
    pub title: String,
    pub rel_path: String,
    pub abs_path: String,
    pub heading_path: String,
    pub highlight_start: i64,
    pub highlight_end: i64,
    pub total_lines: i64,
    pub lines: Vec<NumberedLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NumberedLine {
    pub number: i64,
    pub text: String,
    pub highlighted: bool,
}

struct ParsedPassage {
    heading_path: String,
    line_start: i64,
    line_end: i64,
    char_start: i64,
    char_end: i64,
    content: String,
}

/// 生成中英双语 FTS5 索引串：保留英文/数字词元，并对连续 CJK 字符做 2-gram 切分，
/// 避免 SQLite 默认 unicode61 分词器把整句中文当成一个词导致无法子串命中。
pub fn cjk_tokenize(text: &str) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut cjk_run: Vec<char> = Vec::new();
    let mut ascii_run = String::new();

    let flush_cjk = |run: &mut Vec<char>, out: &mut Vec<String>| {
        if run.is_empty() {
            return;
        }
        if run.len() == 1 {
            out.push(run[0].to_string());
        } else {
            for win in run.windows(2) {
                let mut pair = String::with_capacity(8);
                pair.push(win[0]);
                pair.push(win[1]);
                out.push(pair);
            }
        }
        run.clear();
    };

    let flush_ascii = |run: &mut String, out: &mut Vec<String>| {
        if !run.is_empty() {
            out.push(run.to_lowercase());
            run.clear();
        }
    };

    for ch in text.chars() {
        if is_cjk(ch) {
            flush_ascii(&mut ascii_run, &mut tokens);
            cjk_run.push(ch);
        } else if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ch == '.' {
            flush_cjk(&mut cjk_run, &mut tokens);
            ascii_run.push(ch);
        } else {
            flush_cjk(&mut cjk_run, &mut tokens);
            flush_ascii(&mut ascii_run, &mut tokens);
        }
    }
    flush_cjk(&mut cjk_run, &mut tokens);
    flush_ascii(&mut ascii_run, &mut tokens);
    tokens.join(" ")
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0xF900..=0xFAFF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
    )
}

/// 将用户查询拆成去重后的检索词元（英文词 + 中文 2-gram），用于构造安全的 FTS5 OR 查询。
fn query_terms(query: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in cjk_tokenize(query).split_whitespace() {
        let cleaned: String = raw
            .chars()
            .filter(|c| c.is_alphanumeric() || is_cjk(*c))
            .collect();
        if cleaned.is_empty() {
            continue;
        }
        if seen.insert(cleaned.clone()) {
            out.push(cleaned);
        }
    }
    out
}

/// 解析原文为带标题路径、精确行号与字符偏移的结构化段落。
fn split_into_passages(text: &str, is_markdown: bool) -> Vec<ParsedPassage> {
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return Vec::new();
    }

    let mut heading_stack: Vec<(usize, String)> = Vec::new();
    let mut passages: Vec<ParsedPassage> = Vec::new();

    let mut buf = String::new();
    let mut buf_start_line: i64 = 1;
    let mut buf_end_line: i64 = 1;
    let mut buf_char_start: i64 = 0;
    let mut cur_char: i64 = 0;
    let mut in_frontmatter = false;
    let mut in_code_fence = false;

    let flush = |passages: &mut Vec<ParsedPassage>,
                 buf: &mut String,
                 start_line: i64,
                 end_line: i64,
                 char_start: i64,
                 char_end: i64,
                 stack: &[(usize, String)]| {
        let trimmed = buf.trim();
        if trimmed.is_empty() {
            buf.clear();
            return;
        }
        let heading_path = stack
            .iter()
            .map(|(_, h)| h.as_str())
            .collect::<Vec<_>>()
            .join(" > ");
        passages.push(ParsedPassage {
            heading_path,
            line_start: start_line,
            line_end: end_line,
            char_start,
            char_end,
            content: trimmed.to_string(),
        });
        buf.clear();
    };

    for (idx, line) in lines.iter().enumerate() {
        let line_no = (idx + 1) as i64;
        let line_chars = line.chars().count() as i64 + 1;

        if is_markdown && idx == 0 && line.trim() == "---" {
            in_frontmatter = true;
            cur_char += line_chars;
            continue;
        }
        if in_frontmatter {
            if line.trim() == "---" {
                in_frontmatter = false;
            }
            cur_char += line_chars;
            continue;
        }

        let trimmed = line.trim();
        if is_markdown && trimmed.starts_with("```") {
            in_code_fence = !in_code_fence;
        }

        if is_markdown && !in_code_fence && let Some((level, title)) = parse_md_heading(trimmed) {
            flush(
                &mut passages,
                &mut buf,
                buf_start_line,
                buf_end_line,
                buf_char_start,
                cur_char,
                &heading_stack,
            );
            while heading_stack.last().is_some_and(|(l, _)| *l >= level) {
                heading_stack.pop();
            }
            heading_stack.push((level, title));
            buf_start_line = line_no;
            buf_end_line = line_no;
            buf_char_start = cur_char;
            buf.push_str(line);
            buf.push('\n');
            cur_char += line_chars;
            continue;
        }

        if trimmed.is_empty() && buf.chars().count() >= TARGET_PASSAGE_CHARS / 2 {
            flush(
                &mut passages,
                &mut buf,
                buf_start_line,
                buf_end_line,
                buf_char_start,
                cur_char,
                &heading_stack,
            );
            cur_char += line_chars;
            buf_start_line = line_no + 1;
            buf_end_line = line_no + 1;
            buf_char_start = cur_char;
            continue;
        }

        if buf.is_empty() {
            buf_start_line = line_no;
            buf_char_start = cur_char;
        }
        buf.push_str(line);
        buf.push('\n');
        buf_end_line = line_no;
        cur_char += line_chars;

        if buf.chars().count() >= TARGET_PASSAGE_CHARS && !in_code_fence {
            flush(
                &mut passages,
                &mut buf,
                buf_start_line,
                buf_end_line,
                buf_char_start,
                cur_char,
                &heading_stack,
            );
            buf_start_line = line_no + 1;
            buf_end_line = line_no + 1;
            buf_char_start = cur_char;
        }
    }

    flush(
        &mut passages,
        &mut buf,
        buf_start_line,
        buf_end_line,
        buf_char_start,
        cur_char,
        &heading_stack,
    );
    passages
}

fn parse_md_heading(line: &str) -> Option<(usize, String)> {
    let hashes = line.bytes().take_while(|&b| b == b'#').count();
    if !(1..=6).contains(&hashes) {
        return None;
    }
    let rest = line[hashes..].trim();
    if rest.is_empty() || !line[hashes..].starts_with(' ') {
        return None;
    }
    Some((hashes, rest.trim_end_matches('#').trim().to_string()))
}

fn title_of(rel_path: &str, text: &str, is_markdown: bool) -> String {
    if is_markdown {
        for line in text.lines().take(20) {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("title:") {
                let cleaned = rest.trim().trim_matches('"').trim_matches('\'').trim();
                if !cleaned.is_empty() {
                    return cleaned.to_string();
                }
            }
            if let Some((1, heading)) = parse_md_heading(trimmed) {
                return heading;
            }
        }
    }
    Path::new(rel_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(rel_path)
        .to_string()
}

/// 确保内置 `knowledge/` 目录作为默认文件夹挂载到 SAG-Wiki。
pub fn ensure_builtin_folder(conn: &Connection, vault_root: &Path) -> Result<SagFolder, String> {
    let abs = vault_root.to_string_lossy().to_string();
    conn.execute(
        "INSERT INTO sag_folders(id, path, name, is_builtin)
         VALUES (?1, ?2, 'Resumer 知识库', 1)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path",
        params![BUILTIN_FOLDER_ID, abs],
    )
    .map_err(|e| format!("初始化内置 SAG 目录失败: {e}"))?;
    get_folder(conn, BUILTIN_FOLDER_ID)?.ok_or_else(|| "内置 SAG 目录不存在".into())
}

pub fn list_folders(conn: &Connection) -> Result<Vec<SagFolder>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, path, name, is_builtin, last_indexed_at, doc_count, passage_count
             FROM sag_folders ORDER BY is_builtin DESC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(SagFolder {
                id: row.get(0)?,
                path: row.get(1)?,
                name: row.get(2)?,
                is_builtin: row.get::<_, i64>(3)? != 0,
                last_indexed_at: row.get(4)?,
                doc_count: row.get(5)?,
                passage_count: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn get_folder(conn: &Connection, id: &str) -> Result<Option<SagFolder>, String> {
    conn.query_row(
        "SELECT id, path, name, is_builtin, last_indexed_at, doc_count, passage_count
         FROM sag_folders WHERE id = ?1",
        [id],
        |row| {
            Ok(SagFolder {
                id: row.get(0)?,
                path: row.get(1)?,
                name: row.get(2)?,
                is_builtin: row.get::<_, i64>(3)? != 0,
                last_indexed_at: row.get(4)?,
                doc_count: row.get(5)?,
                passage_count: row.get(6)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn add_folder(conn: &Connection, path: &Path) -> Result<SagFolder, String> {
    let canonical = std::fs::canonicalize(path)
        .map_err(|e| format!("无法访问文件夹 {}: {e}", path.display()))?;
    if !canonical.is_dir() {
        return Err("所选路径不是文件夹".into());
    }
    let path_str = canonical.to_string_lossy().to_string();
    if let Some(existing_id) = conn
        .query_row(
            "SELECT id FROM sag_folders WHERE path = ?1",
            [&path_str],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        return get_folder(conn, &existing_id)?.ok_or_else(|| "目录读取失败".into());
    }
    let id = uuid::Uuid::new_v4().to_string();
    let name = canonical
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("本地文件夹")
        .to_string();
    conn.execute(
        "INSERT INTO sag_folders(id, path, name, is_builtin) VALUES (?1, ?2, ?3, 0)",
        params![id, path_str, name],
    )
    .map_err(|e| format!("添加文件夹失败: {e}"))?;
    get_folder(conn, &id)?.ok_or_else(|| "目录读取失败".into())
}

pub fn remove_folder(conn: &Connection, id: &str) -> Result<(), String> {
    let folder = get_folder(conn, id)?.ok_or_else(|| "文件夹不存在".to_string())?;
    if folder.is_builtin {
        return Err("内置知识库目录不可移除".into());
    }
    conn.execute(
        "DELETE FROM sag_passages_fts WHERE doc_id IN (SELECT id FROM sag_documents WHERE folder_id = ?1)",
        [id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM sag_folders WHERE id = ?1", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with('.') || IGNORED_DIRS.contains(&name_str.as_ref()) {
            continue;
        }
        if path.is_dir() {
            collect_files(root, &path, out);
        } else if path.is_file() {
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if SUPPORTED_EXTS.contains(&ext.as_str())
                && let Ok(rel) = path.strip_prefix(root)
            {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                // 跳过旧版自动生成的 index.md / log.md 噪音，保留用户内容与原文
                if matches!(rel_str.as_str(), "index.md" | "log.md") {
                    continue;
                }
                out.push((rel_str, path));
            }
        }
    }
}

/// 增量极速索引指定文件夹（零 LLM 调用）。
pub fn index_folder(conn: &Connection, folder_id: &str) -> Result<IndexStats, String> {
    let started = Instant::now();
    let folder = get_folder(conn, folder_id)?.ok_or_else(|| "文件夹不存在".to_string())?;
    let root = PathBuf::from(&folder.path);
    if !root.is_dir() {
        return Err(format!("目录不存在或无法访问：{}", folder.path));
    }

    let mut files = Vec::new();
    collect_files(&root, &root, &mut files);
    files.sort_by(|a, b| a.0.cmp(&b.0));

    let mut existing: HashMap<String, (String, i64, i64)> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, rel_path, size_bytes, mtime_secs FROM sag_documents WHERE folder_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([folder_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            existing.insert(row.1, (row.0, row.2, row.3));
        }
    }

    let mut seen_rel = HashSet::new();
    let mut docs_indexed = 0usize;
    let mut docs_skipped = 0usize;

    for (rel_path, abs_path) in files {
        seen_rel.insert(rel_path.clone());
        let Ok(meta) = std::fs::metadata(&abs_path) else {
            continue;
        };
        let size = meta.len() as i64;
        if meta.len() > MAX_INDEX_FILE_BYTES {
            continue;
        }
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        if let Some((_, old_size, old_mtime)) = existing.get(&rel_path)
            && *old_size == size
            && *old_mtime == mtime
        {
            docs_skipped += 1;
            continue;
        }

        let ext = abs_path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        let is_md = matches!(ext.as_str(), "md" | "markdown");
        let bytes = match std::fs::read(&abs_path) {
            Ok(b) => b,
            Err(_) => continue,
        };
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let filename = abs_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&rel_path);

        let (text, status, error_msg) = match if matches!(ext.as_str(), "md" | "markdown" | "txt")
        {
            Ok(String::from_utf8_lossy(&bytes).into_owned())
        } else {
            import::extract_knowledge_text(filename, &bytes)
        } {
            Ok(t) => (t, "ready".to_string(), String::new()),
            Err(e) => (String::new(), "error".to_string(), e),
        };

        let title = title_of(&rel_path, &text, is_md);
        let char_count = text.chars().count() as i64;
        let line_count = text.lines().count().max(1) as i64;
        let doc_id = existing
            .get(&rel_path)
            .map(|(id, _, _)| id.clone())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

        conn.execute(
            "INSERT INTO sag_documents(
                id, folder_id, rel_path, abs_path, title, ext, size_bytes, mtime_secs,
                content_hash, char_count, line_count, status, error, indexed_at
             ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,unixepoch())
             ON CONFLICT(folder_id, rel_path) DO UPDATE SET
                abs_path=excluded.abs_path, title=excluded.title, ext=excluded.ext,
                size_bytes=excluded.size_bytes, mtime_secs=excluded.mtime_secs,
                content_hash=excluded.content_hash, char_count=excluded.char_count,
                line_count=excluded.line_count, status=excluded.status,
                error=excluded.error, indexed_at=unixepoch()",
            params![
                doc_id,
                folder_id,
                rel_path,
                abs_path.to_string_lossy().to_string(),
                title,
                ext,
                size,
                mtime,
                hash,
                char_count,
                line_count,
                status,
                error_msg
            ],
        )
        .map_err(|e| e.to_string())?;

        conn.execute("DELETE FROM sag_passages WHERE doc_id = ?1", [&doc_id])
            .map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM sag_passages_fts WHERE doc_id = ?1", [&doc_id])
            .map_err(|e| e.to_string())?;

        if status == "ready" && !text.trim().is_empty() {
            let passages = split_into_passages(&text, is_md);
            for (seq, p) in passages.into_iter().enumerate() {
                let passage_id = format!("{doc_id}:{seq}");
                let cjk = cjk_tokenize(&format!("{} {} {}", title, p.heading_path, p.content));
                conn.execute(
                    "INSERT INTO sag_passages(id, doc_id, seq, heading_path, line_start, line_end, char_start, char_end, content)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                    params![
                        passage_id,
                        doc_id,
                        seq as i64,
                        p.heading_path,
                        p.line_start,
                        p.line_end,
                        p.char_start,
                        p.char_end,
                        p.content
                    ],
                )
                .map_err(|e| e.to_string())?;
                conn.execute(
                    "INSERT INTO sag_passages_fts(passage_id, doc_id, doc_title, heading_path, content, cjk_tokens)
                     VALUES (?1,?2,?3,?4,?5,?6)",
                    params![passage_id, doc_id, title, p.heading_path, p.content, cjk],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        docs_indexed += 1;
    }

    let mut docs_removed = 0usize;
    for (rel_path, (doc_id, _, _)) in existing {
        if !seen_rel.contains(&rel_path) {
            conn.execute("DELETE FROM sag_passages_fts WHERE doc_id = ?1", [&doc_id])
                .map_err(|e| e.to_string())?;
            conn.execute("DELETE FROM sag_documents WHERE id = ?1", [&doc_id])
                .map_err(|e| e.to_string())?;
            docs_removed += 1;
        }
    }

    let doc_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sag_documents WHERE folder_id = ?1",
            [folder_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let passage_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sag_passages p JOIN sag_documents d ON d.id = p.doc_id WHERE d.folder_id = ?1",
            [folder_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    conn.execute(
        "UPDATE sag_folders SET last_indexed_at = unixepoch(), doc_count = ?1, passage_count = ?2 WHERE id = ?3",
        params![doc_count, passage_count, folder_id],
    )
    .map_err(|e| e.to_string())?;

    Ok(IndexStats {
        folders: 1,
        docs_indexed,
        docs_skipped,
        docs_removed,
        passages_total: passage_count,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

pub fn sync_all(conn: &Connection, vault_root: &Path) -> Result<IndexStats, String> {
    let started = Instant::now();
    ensure_builtin_folder(conn, vault_root)?;
    let folders = list_folders(conn)?;
    let mut total = IndexStats {
        folders: folders.len(),
        docs_indexed: 0,
        docs_skipped: 0,
        docs_removed: 0,
        passages_total: 0,
        elapsed_ms: 0,
    };
    for f in folders {
        if let Ok(stats) = index_folder(conn, &f.id) {
            total.docs_indexed += stats.docs_indexed;
            total.docs_skipped += stats.docs_skipped;
            total.docs_removed += stats.docs_removed;
            total.passages_total += stats.passages_total;
        }
    }
    total.elapsed_ms = started.elapsed().as_millis() as u64;
    Ok(total)
}

pub fn list_documents(
    conn: &Connection,
    folder_id: Option<&str>,
    query: Option<&str>,
) -> Result<Vec<SagDocument>, String> {
    let q = query.unwrap_or("").trim().to_lowercase();
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.folder_id, f.name, d.rel_path, d.abs_path, d.title, d.ext,
                    d.size_bytes, d.mtime_secs, d.char_count, d.line_count, d.status, d.error, d.indexed_at
             FROM sag_documents d
             JOIN sag_folders f ON f.id = d.folder_id
             WHERE (?1 IS NULL OR d.folder_id = ?1)
             ORDER BY f.is_builtin DESC, d.rel_path ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([folder_id], |r| {
            Ok(SagDocument {
                id: r.get(0)?,
                folder_id: r.get(1)?,
                folder_name: r.get(2)?,
                rel_path: r.get(3)?,
                abs_path: r.get(4)?,
                title: r.get(5)?,
                ext: r.get(6)?,
                size_bytes: r.get(7)?,
                mtime_secs: r.get(8)?,
                char_count: r.get(9)?,
                line_count: r.get(10)?,
                status: r.get(11)?,
                error: r.get(12)?,
                indexed_at: r.get(13)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for doc in rows.flatten() {
        if q.is_empty()
            || doc.title.to_lowercase().contains(&q)
            || doc.rel_path.to_lowercase().contains(&q)
        {
            out.push(doc);
        }
    }
    Ok(out)
}

fn make_snippet(content: &str, terms: &[String]) -> String {
    let trimmed = content.trim();
    if trimmed.chars().count() <= 240 {
        return trimmed.to_string();
    }
    let lower = trimmed.to_lowercase();
    let hit_byte = terms
        .iter()
        .filter_map(|t| lower.find(&t.to_lowercase()))
        .min()
        .unwrap_or(0);
    let chars: Vec<char> = trimmed.chars().collect();
    let hit_char = trimmed[..hit_byte.min(trimmed.len())].chars().count();
    let start = hit_char.saturating_sub(60);
    let end = (start + 220).min(chars.len());
    let mut s = String::new();
    if start > 0 {
        s.push('…');
    }
    s.extend(&chars[start..end]);
    if end < chars.len() {
        s.push('…');
    }
    s
}

/// SAG2 查询时证据检索：
/// 1) 中英双语 FTS5 召回 + 标题路径/文档标题加权 + 词元覆盖度打分；
/// 2) 支持按 `folder_id` 或 `@` 指定的 `doc_ids` 精确限定范围；
/// 3) 自动保留精确原文位置（heading_path, line_start..=line_end, char_start..=char_end）。
pub fn search_evidence(
    conn: &Connection,
    query: &str,
    folder_id: Option<&str>,
    doc_ids: Option<&[String]>,
    limit: usize,
) -> Result<Vec<EvidencePassage>, String> {
    let limit = limit.clamp(1, 30);
    let terms = query_terms(query);
    if terms.is_empty() {
        // 空查询但指定了 @ 文档时，返回这些文档的起始段落供直接问答
        if let Some(ids) = doc_ids
            && !ids.is_empty()
        {
            return top_passages_of_docs(conn, ids, limit);
        }
        return Ok(Vec::new());
    }

    let match_expr = terms
        .iter()
        .take(16)
        .map(|t| format!("\"{}\"", t.replace('"', "")))
        .collect::<Vec<_>>()
        .join(" OR ");

    let doc_filter: Option<HashSet<&str>> = doc_ids
        .filter(|ids| !ids.is_empty())
        .map(|ids| ids.iter().map(String::as_str).collect());

    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.doc_id, d.folder_id, f.name, d.rel_path, d.abs_path, d.title,
                    p.heading_path, p.line_start, p.line_end, p.char_start, p.char_end,
                    p.content, bm25(sag_passages_fts) AS rank
             FROM sag_passages_fts
             JOIN sag_passages p ON p.id = sag_passages_fts.passage_id
             JOIN sag_documents d ON d.id = p.doc_id
             JOIN sag_folders f ON f.id = d.folder_id
             WHERE sag_passages_fts MATCH ?1
               AND (?2 IS NULL OR d.folder_id = ?2)
             ORDER BY rank ASC
             LIMIT ?3",
        )
        .map_err(|e| e.to_string())?;

    let fetch_limit = (limit * 4).max(32) as i64;
    let rows = stmt
        .query_map(params![match_expr, folder_id, fetch_limit], |r| {
            Ok((
                EvidencePassage {
                    passage_id: r.get(0)?,
                    doc_id: r.get(1)?,
                    folder_id: r.get(2)?,
                    folder_name: r.get(3)?,
                    rel_path: r.get(4)?,
                    abs_path: r.get(5)?,
                    title: r.get(6)?,
                    heading_path: r.get(7)?,
                    line_start: r.get(8)?,
                    line_end: r.get(9)?,
                    char_start: r.get(10)?,
                    char_end: r.get(11)?,
                    content: r.get(12)?,
                    snippet: String::new(),
                    score: 0.0,
                },
                r.get::<_, f64>(13).unwrap_or(0.0),
            ))
        })
        .map_err(|e| e.to_string())?;

    let query_lower = query.trim().to_lowercase();
    let mut scored: Vec<EvidencePassage> = Vec::new();
    for item in rows.flatten() {
        let (mut p, bm25_rank) = item;
        if let Some(ref allowed) = doc_filter
            && !allowed.contains(p.doc_id.as_str())
        {
            continue;
        }
        let content_lower = p.content.to_lowercase();
        let heading_lower = p.heading_path.to_lowercase();
        let title_lower = p.title.to_lowercase();

        let matched_terms = terms
            .iter()
            .filter(|t| {
                let tl = t.to_lowercase();
                content_lower.contains(&tl)
                    || heading_lower.contains(&tl)
                    || title_lower.contains(&tl)
            })
            .count();
        let coverage = matched_terms as f64 / terms.len().max(1) as f64;
        let heading_hits = terms
            .iter()
            .filter(|t| heading_lower.contains(&t.to_lowercase()))
            .count() as f64;
        let title_hits = terms
            .iter()
            .filter(|t| title_lower.contains(&t.to_lowercase()))
            .count() as f64;
        let exact_bonus = if !query_lower.is_empty() && content_lower.contains(&query_lower) {
            2.5
        } else {
            0.0
        };
        let base = (-bm25_rank).max(0.1);
        p.score = (base * (1.0 + coverage) + heading_hits * 1.4 + title_hits * 1.1 + exact_bonus)
            * 10.0;
        p.score = (p.score * 10.0).round() / 10.0;
        p.snippet = make_snippet(&p.content, &terms);
        scored.push(p);
    }

    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    scored.truncate(limit);

    // 若用户显式 @ 了文件但 FTS 没命中任何段落，仍带出这些文件的首段作为上下文。
    if scored.is_empty()
        && let Some(ids) = doc_ids
        && !ids.is_empty()
    {
        return top_passages_of_docs(conn, ids, limit);
    }
    Ok(scored)
}

fn top_passages_of_docs(
    conn: &Connection,
    doc_ids: &[String],
    limit: usize,
) -> Result<Vec<EvidencePassage>, String> {
    let mut out = Vec::new();
    for doc_id in doc_ids {
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.doc_id, d.folder_id, f.name, d.rel_path, d.abs_path, d.title,
                        p.heading_path, p.line_start, p.line_end, p.char_start, p.char_end, p.content
                 FROM sag_passages p
                 JOIN sag_documents d ON d.id = p.doc_id
                 JOIN sag_folders f ON f.id = d.folder_id
                 WHERE p.doc_id = ?1
                 ORDER BY p.seq ASC LIMIT 4",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([doc_id], |r| {
                let content: String = r.get(12)?;
                let snippet = content.chars().take(220).collect();
                Ok(EvidencePassage {
                    passage_id: r.get(0)?,
                    doc_id: r.get(1)?,
                    folder_id: r.get(2)?,
                    folder_name: r.get(3)?,
                    rel_path: r.get(4)?,
                    abs_path: r.get(5)?,
                    title: r.get(6)?,
                    heading_path: r.get(7)?,
                    line_start: r.get(8)?,
                    line_end: r.get(9)?,
                    char_start: r.get(10)?,
                    char_end: r.get(11)?,
                    content,
                    snippet,
                    score: 1.0,
                })
            })
            .map_err(|e| e.to_string())?;
        for p in rows.flatten() {
            if out.len() < limit {
                out.push(p);
            }
        }
    }
    Ok(out)
}

/// 读取指定文档或段落的带行号原文，自动高亮 `line_start..=line_end`（用于点击引用溯源）。
pub fn read_passage(
    conn: &Connection,
    doc_id: Option<&str>,
    passage_id: Option<&str>,
    context_lines: usize,
) -> Result<PassageView, String> {
    let (resolved_doc_id, heading_path, hl_start, hl_end) = if let Some(pid) = passage_id {
        conn.query_row(
            "SELECT doc_id, heading_path, line_start, line_end FROM sag_passages WHERE id = ?1",
            [pid],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "未找到对应的原文段落".to_string())?
    } else if let Some(did) = doc_id {
        (did.to_string(), String::new(), 1, 1)
    } else {
        return Err("需要提供 docId 或 passageId".into());
    };

    let (title, rel_path, abs_path, ext): (String, String, String, String) = conn
        .query_row(
            "SELECT title, rel_path, abs_path, ext FROM sag_documents WHERE id = ?1",
            [&resolved_doc_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "未找到对应的文档".to_string())?;

    let path = PathBuf::from(&abs_path);
    let raw_text = if matches!(ext.as_str(), "md" | "markdown" | "txt") && path.is_file() {
        std::fs::read_to_string(&path).map_err(|e| format!("读取原文失败: {e}"))?
    } else if path.is_file() {
        let bytes = std::fs::read(&path).map_err(|e| format!("读取原文失败: {e}"))?;
        let filename = path.file_name().and_then(|s| s.to_str()).unwrap_or(&rel_path);
        import::extract_knowledge_text(filename, &bytes)?
    } else {
        // 原文件若已移动，退回到 SQLite 中保存的段落原文
        let mut stmt = conn
            .prepare("SELECT content FROM sag_passages WHERE doc_id = ?1 ORDER BY seq ASC")
            .map_err(|e| e.to_string())?;
        let parts: Vec<String> = stmt
            .query_map([&resolved_doc_id], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();
        parts.join("\n\n")
    };

    let all_lines: Vec<&str> = raw_text.lines().collect();
    let total_lines = all_lines.len() as i64;
    let ctx = context_lines as i64;
    let window_start = if passage_id.is_some() && ctx > 0 {
        (hl_start - ctx).max(1)
    } else {
        1
    };
    let window_end = if passage_id.is_some() && ctx > 0 {
        (hl_end + ctx).min(total_lines.max(1))
    } else {
        total_lines.min(400)
    };

    let mut lines = Vec::new();
    for idx in window_start..=window_end {
        if let Some(text) = all_lines.get((idx - 1) as usize) {
            lines.push(NumberedLine {
                number: idx,
                text: (*text).to_string(),
                highlighted: passage_id.is_some() && idx >= hl_start && idx <= hl_end,
            });
        }
    }

    Ok(PassageView {
        doc_id: resolved_doc_id,
        title,
        rel_path,
        abs_path,
        heading_path,
        highlight_start: hl_start,
        highlight_end: hl_end,
        total_lines,
        lines,
    })
}

/// 生成给 AI 系统提示词的极简目录摘要（替代旧版 Karpathy index.md）。
pub fn catalog_summary(conn: &Connection) -> Result<String, String> {
    let folders = list_folders(conn)?;
    if folders.is_empty() {
        return Ok("尚未挂载知识目录".into());
    }
    Ok(folders
        .iter()
        .map(|f| format!("{}（{} 篇文档，{} 个段落）", f.name, f.doc_count, f.passage_count))
        .collect::<Vec<_>>()
        .join("；"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indexes_local_folder_with_heading_paths_and_line_citations() {
        let root = std::env::temp_dir().join(format!("sag-wiki-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(
            root.join("notes/bytedance.md"),
            "# 字节跳动面试复盘\n\n## 系统设计\n\n重点问了缓存穿透与布隆过滤器的误判率权衡。\n\n## 反问环节\n\n团队主要负责推荐引擎召回链路。\n",
        )
        .unwrap();

        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate::run(&conn).unwrap();
        let folder = add_folder(&conn, &root).unwrap();
        let stats = index_folder(&conn, &folder.id).unwrap();
        assert_eq!(stats.docs_indexed, 1);
        assert!(stats.passages_total >= 2);

        // 增量跳过未修改文件
        let stats2 = index_folder(&conn, &folder.id).unwrap();
        assert_eq!(stats2.docs_indexed, 0);
        assert_eq!(stats2.docs_skipped, 1);

        // 中文 2-gram 精确命中，并带标题路径与行号
        let hits = search_evidence(&conn, "缓存穿透 布隆过滤器", Some(&folder.id), None, 5).unwrap();
        assert!(!hits.is_empty());
        assert_eq!(hits[0].title, "字节跳动面试复盘");
        assert!(hits[0].heading_path.contains("系统设计"));
        assert!(hits[0].line_start >= 3);

        // 点击引用可读出高亮原文
        let view = read_passage(&conn, None, Some(&hits[0].passage_id), 2).unwrap();
        assert!(view.lines.iter().any(|l| l.highlighted && l.text.contains("布隆过滤器")));

        let _ = std::fs::remove_dir_all(&root);
    }
}
