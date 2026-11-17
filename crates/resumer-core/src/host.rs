use std::path::{Path, PathBuf};

use crate::db::AppDb;
use crate::knowledge;

const DB_FILE: &str = "reseumer.db";

/// 一个应用数据目录上的运行实例：数据库连接与知识库。
pub struct Host {
    pub db: AppDb,
    pub data_dir: PathBuf,
}

impl Host {
    /// 打开数据目录并完成启动整理。待恢复的备份须在调用前换上
    /// （该步骤目前在 Tauri 的 backup 命令域，迁入核心后并入此处）。
    pub fn open(data_dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
        let db = AppDb::new(&data_dir.join(DB_FILE)).map_err(|e| format!("打开数据库失败: {e}"))?;
        let root = knowledge::ensure(data_dir)?;
        {
            let conn = db.conn.lock().map_err(|e| e.to_string())?;
            knowledge::import_registry::recover(&conn, &root)?;
        }
        knowledge::reindex(&db, &root)?;
        knowledge::index::rebuild_from_disk(&root)?;
        Ok(Self {
            db,
            data_dir: data_dir.to_path_buf(),
        })
    }
}
