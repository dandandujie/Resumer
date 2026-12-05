use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::Value;

use crate::db::AppDb;
use crate::knowledge;

const DB_FILE: &str = "reseumer.db";

/// 核心需要、但只有界面宿主才能提供的平台能力。
pub trait Platform: Send + Sync {
    /// 向界面推送事件。
    fn emit(&self, event: &str, payload: Value);
    /// 让用户选择保存位置；取消时为 None。
    fn pick_save_file(&self, default_name: &str, extension: &str) -> Option<PathBuf>;
    /// 让用户选择已有文件；取消时为空。
    fn pick_files(
        &self,
        title: &str,
        filter: &str,
        extensions: &[&str],
        multiple: bool,
    ) -> Vec<PathBuf>;
    /// 让用户选择一个本地文件夹（供 SAG-Wiki 挂载本地知识目录）；取消时为 None。
    fn pick_folder(&self, title: &str) -> Option<PathBuf> {
        let _ = title;
        None
    }
    /// 用系统默认方式打开文件或目录。
    fn open_path(&self, path: &Path) -> Result<(), String>;
    /// 重新启动应用。
    fn restart(&self);
}

/// 一个应用数据目录上的运行实例：数据库、知识库与宿主提供的平台能力。
pub struct Host {
    pub db: AppDb,
    pub data_dir: PathBuf,
    /// 可嵌入导出文件的字体目录；宿主找不到时为 None。
    pub fonts_dir: Option<PathBuf>,
    pub version: String,
    /// 提醒落库失败时保留的运行期错误，见 commands::note_reminder。
    pub reminder_error: Mutex<Option<String>>,
    pub platform: Box<dyn Platform>,
}

impl Host {
    /// 换上待恢复的备份、打开数据目录并完成启动整理。
    pub fn open(
        data_dir: &Path,
        fonts_dir: Option<PathBuf>,
        version: &str,
        platform: Box<dyn Platform>,
    ) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
        if crate::commands::backup::apply_pending_restore(data_dir)? {
            log::info!("restored database from pending backup");
        }
        let db = AppDb::new(&data_dir.join(DB_FILE)).map_err(|e| format!("打开数据库失败: {e}"))?;
        let root = knowledge::ensure(data_dir)?;
        {
            let conn = db.conn.lock().map_err(|e| e.to_string())?;
            knowledge::import_registry::recover(&conn, &root)?;
            if let Err(err) = knowledge::sag::sync_all(&conn, &root) {
                log::warn!("SAG-Wiki initial sync warning: {err}");
            }
        }
        knowledge::reindex(&db, &root)?;
        Ok(Self {
            db,
            data_dir: data_dir.to_path_buf(),
            fonts_dir,
            version: version.to_owned(),
            reminder_error: Mutex::new(None),
            platform,
        })
    }

    pub fn emit(&self, event: &str, payload: impl Serialize) {
        match serde_json::to_value(payload) {
            Ok(value) => self.platform.emit(event, value),
            Err(error) => log::error!("event {event} not serializable: {error}"),
        }
    }
}
