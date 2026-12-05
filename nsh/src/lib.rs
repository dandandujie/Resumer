//! Resumer 的 nsh 宿主：TSX 界面从 `resumer/native` 导入这里的导出，
//! 业务全部委托给 resumer-core，这里只提供数据目录、文件对话框与事件通道。

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use nsh_core::{JsonValue, prelude::*};
use resumer_core::host::{Host, Platform};
use serde_json::json;
use tokio::sync::{Mutex, mpsc};

/// 新版独立数据目录；首次启动若检测到旧版 Tauri 数据目录存在，会自动无损迁入。
const DATA_DIR_NAME: &str = "com.reseumer.desktop.nsh";
/// 旧版 Tauri 应用的数据目录名，用于首次启动自动迁入（只复制不删除原目录）。
const LEGACY_DATA_DIR_NAME: &str = "com.reseumer.desktop";
/// 自动迁移完成标记，避免重复迁移或覆盖新数据。
const MIGRATED_MARKER: &str = ".migrated-from-legacy";
/// 指定数据目录（绝对路径），供测试与验收隔离数据（设置后不触发旧版自动迁入）。
const DATA_DIR_ENV: &str = "RESUMER_DATA_DIR";
/// 由界面执行的重启请求，见 lib/api.ts。
const RESTART_EVENT: &str = "app-restart";

#[native_module("resumer/native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Core>()
        .module::<Settings>()
        .module::<Qr>()
        .module::<Fonts>();
}

struct Events {
    sender: mpsc::UnboundedSender<JsonValue>,
    receiver: Mutex<mpsc::UnboundedReceiver<JsonValue>>,
}

fn events() -> &'static Events {
    static EVENTS: OnceLock<Events> = OnceLock::new();
    EVENTS.get_or_init(|| {
        let (sender, receiver) = mpsc::unbounded_channel();
        Events {
            sender,
            receiver: Mutex::new(receiver),
        }
    })
}

struct Desktop;

impl Platform for Desktop {
    fn emit(&self, event: &str, payload: JsonValue) {
        // 接收端与进程同寿命，发送不会失败。
        let _ = events()
            .sender
            .send(json!({ "event": event, "payload": payload }));
    }

    fn pick_save_file(&self, default_name: &str, extension: &str) -> Option<PathBuf> {
        rfd::FileDialog::new()
            .set_file_name(default_name)
            .add_filter(extension.to_uppercase(), &[extension])
            .save_file()
    }

    fn pick_files(
        &self,
        title: &str,
        filter: &str,
        extensions: &[&str],
        multiple: bool,
    ) -> Vec<PathBuf> {
        let dialog = rfd::FileDialog::new()
            .set_title(title)
            .add_filter(filter, extensions);
        if multiple {
            dialog.pick_files().unwrap_or_default()
        } else {
            dialog.pick_file().into_iter().collect()
        }
    }

    fn pick_folder(&self, title: &str) -> Option<PathBuf> {
        rfd::FileDialog::new().set_title(title).pick_folder()
    }

    fn open_path(&self, path: &Path) -> Result<(), String> {
        open::that(path).map_err(|e| e.to_string())
    }

    fn restart(&self) {
        self.emit(RESTART_EVENT, JsonValue::Null);
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dst)
        .map_err(|e| format!("创建迁移目录 {} 失败: {e}", dst.display()))?;
    for entry in
        std::fs::read_dir(src).map_err(|e| format!("读取旧目录 {} 失败: {e}", src.display()))?
    {
        let entry = entry.map_err(|e| format!("遍历旧目录失败: {e}"))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else if from.is_file() {
            std::fs::copy(&from, &to).map_err(|e| format!("复制 {} 失败: {e}", from.display()))?;
        }
    }
    Ok(())
}

/// 首次启动时将旧版目录（`com.reseumer.desktop`）中的数据库、知识库与设置无损复制到新目录。
/// 仅当新目录尚无数据库、无待恢复备份、未打过迁移标记且旧目录存在数据库时执行；原目录保持不动。
fn migrate_legacy_dir(legacy: &Path, target: &Path) -> Result<bool, String> {
    let legacy_db = legacy.join("reseumer.db");
    if !legacy_db.is_file() {
        return Ok(false);
    }
    if target.join(MIGRATED_MARKER).exists()
        || target.join("reseumer.db").exists()
        || target.join("reseumer.db.pending").exists()
    {
        return Ok(false);
    }

    std::fs::create_dir_all(target)
        .map_err(|e| format!("创建新数据目录 {} 失败: {e}", target.display()))?;
    let staging = target.join(".legacy-migration-tmp");
    if staging.exists() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    std::fs::create_dir_all(&staging).map_err(|e| format!("创建迁移暂存目录失败: {e}"))?;

    let copy_result = (|| -> Result<(), String> {
        for name in ["reseumer.db", "reseumer.db-wal", "reseumer.db-shm"] {
            let src = legacy.join(name);
            if src.is_file() {
                std::fs::copy(&src, staging.join(name))
                    .map_err(|e| format!("复制旧数据库文件 {name} 失败: {e}"))?;
            }
        }
        let legacy_knowledge = legacy.join("knowledge");
        if legacy_knowledge.is_dir() {
            copy_dir_recursive(&legacy_knowledge, &staging.join("knowledge"))?;
        }
        let legacy_settings = legacy.join(SETTINGS_FILE);
        if legacy_settings.is_file() {
            std::fs::copy(&legacy_settings, staging.join(SETTINGS_FILE))
                .map_err(|e| format!("复制旧设置文件失败: {e}"))?;
        }

        let staged_knowledge = staging.join("knowledge");
        if staged_knowledge.is_dir() && !target.join("knowledge").exists() {
            std::fs::rename(&staged_knowledge, target.join("knowledge"))
                .map_err(|e| format!("放置迁移知识库失败: {e}"))?;
        }
        let staged_settings = staging.join(SETTINGS_FILE);
        if staged_settings.is_file() && !target.join(SETTINGS_FILE).exists() {
            std::fs::rename(&staged_settings, target.join(SETTINGS_FILE))
                .map_err(|e| format!("放置迁移设置失败: {e}"))?;
        }
        for name in ["reseumer.db-wal", "reseumer.db-shm", "reseumer.db"] {
            let staged = staging.join(name);
            if staged.is_file() {
                std::fs::rename(&staged, target.join(name))
                    .map_err(|e| format!("放置迁移数据库文件 {name} 失败: {e}"))?;
            }
        }
        std::fs::write(
            target.join(MIGRATED_MARKER),
            b"migrated from com.reseumer.desktop\n",
        )
        .map_err(|e| format!("写入迁移标记失败: {e}"))?;
        Ok(())
    })();

    let _ = std::fs::remove_dir_all(&staging);
    copy_result?;
    Ok(true)
}

fn data_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV) {
        return Ok(PathBuf::from(dir));
    }
    let base = dirs::data_dir().ok_or_else(|| "无法确定应用数据目录".to_owned())?;
    let target = base.join(DATA_DIR_NAME);
    static MIGRATED: OnceLock<Result<(), String>> = OnceLock::new();
    MIGRATED
        .get_or_init(|| {
            let legacy = base.join(LEGACY_DATA_DIR_NAME);
            migrate_legacy_dir(&legacy, &target).map(|_| ())
        })
        .clone()?;
    Ok(target)
}

/// 内置字体在应用文件里的路径：界面以资源的方式导入它们（lib/bundled-font-assets.ts），所以随应用分发。
const FONTS_ASSET_PATH: &str = "assets/export-fonts";

/// 可嵌入导出文件的字体所在的目录。打包后的应用里，资源在可执行文件旁的 nsh/assets 下
/// （macOS 的应用包里是 Contents/Resources/nsh/assets）；开发时就是本目录下的那一份。
fn fonts_dir() -> Option<PathBuf> {
    let packaged = std::env::current_exe().ok().and_then(|exe| {
        let dir = exe.parent()?;
        [dir.join("../Resources/nsh/assets"), dir.join("nsh/assets")]
            .into_iter()
            .map(|assets| assets.join(FONTS_ASSET_PATH))
            .find(|fonts| fonts.is_dir())
    });
    packaged.or_else(|| {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join(FONTS_ASSET_PATH);
        dev.is_dir().then_some(dev)
    })
}

/// 进程内唯一的核心实例；首次调用时打开，失败原因原样保留给每次调用。
fn host() -> Result<Arc<Host>, String> {
    static HOST: OnceLock<Result<Arc<Host>, String>> = OnceLock::new();
    HOST.get_or_init(|| {
        Host::open(
            &data_dir()?,
            fonts_dir(),
            env!("CARGO_PKG_VERSION"),
            Box::new(Desktop),
        )
        .map(Arc::new)
    })
    .clone()
}

/// 应用核心：数据库、知识库与各项业务命令。
#[module]
pub struct Core;

#[module]
impl Core {
    /// 执行一条核心命令并返回其 JSON 结果；失败时以错误信息拒绝。
    ///
    /// # Rust
    ///
    /// 命令在后台线程上执行，不占用引擎线程。
    pub async fn invoke(command: String, args: JsonValue) -> Result<JsonValue, String> {
        background(async move {
            let host = blocking(host).await.map_err(|e| e.to_string())??;
            resumer_core::commands::invoke(host, &command, args).await
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// 等待核心推送的下一批事件，每项为 `{ event, payload }`；界面循环调用。
    pub async fn events() -> Vec<JsonValue> {
        background(async {
            let mut receiver = events().receiver.lock().await;
            let mut batch = Vec::new();
            receiver.recv_many(&mut batch, usize::MAX).await;
            batch
        })
        .await
        .unwrap_or_default()
    }
}

/// 界面设置文件，位于应用数据目录下。
const SETTINGS_FILE: &str = "ui-settings.json";

type SettingsMap = serde_json::Map<String, JsonValue>;

/// 内存中的界面设置；首次访问时从文件读入，文件损坏时报错而不是当作空设置覆盖掉。
fn settings() -> Result<&'static std::sync::Mutex<SettingsMap>, String> {
    static SETTINGS: OnceLock<Result<std::sync::Mutex<SettingsMap>, String>> = OnceLock::new();
    SETTINGS
        .get_or_init(|| {
            let path = data_dir()?.join(SETTINGS_FILE);
            let map = match std::fs::read(&path) {
                Ok(bytes) => serde_json::from_slice(&bytes)
                    .map_err(|e| format!("界面设置文件损坏（{}）: {e}", path.display()))?,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => SettingsMap::new(),
                Err(e) => return Err(format!("读取界面设置失败: {e}")),
            };
            Ok(std::sync::Mutex::new(map))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// 界面设置的持久存储：字符串键值，保存在应用数据目录。
#[module]
pub struct Settings;

#[module]
impl Settings {
    /// 当前全部设置项；启动时读取一次。
    pub fn snapshot() -> Result<JsonValue, String> {
        let map = settings()?.lock().map_err(|e| e.to_string())?;
        Ok(JsonValue::Object(map.clone()))
    }

    /// 写入一项设置；`value` 为 null 时删除该项。
    pub fn set(key: String, value: Option<String>) -> Result<(), String> {
        let mut map = settings()?.lock().map_err(|e| e.to_string())?;
        match value {
            Some(value) => map.insert(key, JsonValue::String(value)),
            None => map.remove(&key),
        };
        let dir = data_dir()?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // 先写临时文件再改名，避免写到一半时崩溃留下损坏的设置。
        let temp = dir.join(format!("{SETTINGS_FILE}.tmp"));
        let bytes = serde_json::to_vec_pretty(&*map).map_err(|e| e.to_string())?;
        std::fs::write(&temp, bytes).map_err(|e| format!("保存界面设置失败: {e}"))?;
        std::fs::rename(&temp, dir.join(SETTINGS_FILE))
            .map_err(|e| format!("保存界面设置失败: {e}"))
    }
}

/// 二维码四周留白的模块数（与原先纸面的留白一致）。
const QR_MARGIN: usize = 1;

/// `url` 的二维码矩阵：每行一组布尔值，true 为深色模块。
fn qr_matrix(url: &str) -> Result<Vec<Vec<bool>>, String> {
    let code = qrcode::QrCode::new(url.as_bytes()).map_err(|e| format!("二维码生成失败: {e}"))?;
    let width = code.width();
    let dark: Vec<bool> = code
        .to_colors()
        .into_iter()
        .map(|color| color == qrcode::Color::Dark)
        .collect();
    Ok(dark.chunks(width).map(<[bool]>::to_vec).collect())
}

/// 纸面与导出文件里的二维码。
#[module]
pub struct Qr;

#[module]
impl Qr {
    /// `url` 的二维码，边长 `size` 像素的 SVG 文本（白底黑码）。
    pub fn svg(url: String, size: u32) -> Result<String, String> {
        let matrix = qr_matrix(&url)?;
        let side = matrix.len() + QR_MARGIN * 2;
        let mut path = String::new();
        for (y, row) in matrix.iter().enumerate() {
            for (x, _) in row.iter().enumerate().filter(|(_, dark)| **dark) {
                path.push_str(&format!("M{} {}h1v1h-1z", x + QR_MARGIN, y + QR_MARGIN));
            }
        }
        Ok(format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{size}\" height=\"{size}\" \
             viewBox=\"0 0 {side} {side}\" shape-rendering=\"crispEdges\">\
             <path fill=\"#ffffff\" d=\"M0 0h{side}v{side}H0z\"/><path fill=\"#000000\" d=\"{path}\"/></svg>"
        ))
    }

    /// `url` 的二维码，边长约 `size` 像素的 PNG，以 data URL 返回（写入 DOCX 用）。
    pub fn png(url: String, size: u32) -> Result<String, String> {
        use base64::Engine;
        let matrix = qr_matrix(&url)?;
        let side = (matrix.len() + QR_MARGIN * 2) as u32;
        let scale = (size / side).max(1);
        let image = image::GrayImage::from_fn(side * scale, side * scale, |x, y| {
            let (column, row) = ((x / scale) as usize, (y / scale) as usize);
            let dark = row >= QR_MARGIN
                && column >= QR_MARGIN
                && matrix
                    .get(row - QR_MARGIN)
                    .and_then(|cells| cells.get(column - QR_MARGIN))
                    .copied()
                    .unwrap_or(false);
            image::Luma([if dark { 0 } else { 255 }])
        });
        let mut bytes = std::io::Cursor::new(Vec::new());
        image
            .write_to(&mut bytes, image::ImageFormat::Png)
            .map_err(|e| format!("二维码生成失败: {e}"))?;
        Ok(format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes.into_inner())
        ))
    }
}

/// 本机已安装的字体；首次查询时扫描系统字体目录。
fn font_database() -> &'static fontdb::Database {
    static DATABASE: OnceLock<fontdb::Database> = OnceLock::new();
    DATABASE.get_or_init(|| {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        database
    })
}

/// 本机字体查询：导出 Word 时写入预览实际用到的字体名。
#[module]
pub struct Fonts;

#[module]
impl Fonts {
    /// `families` 里的每个字体族名本机是否已安装（按族名匹配，含本地化名称），顺序与入参一致。
    ///
    /// # Rust
    ///
    /// 扫描系统字体较慢，在后台线程上执行。
    pub async fn installed(families: Vec<String>) -> Result<Vec<bool>, String> {
        blocking(move || {
            let database = font_database();
            families
                .iter()
                .map(|family| {
                    database.faces().any(|face| {
                        face.families
                            .iter()
                            .any(|(name, _)| name.eq_ignore_ascii_case(family))
                    })
                })
                .collect()
        })
        .await
        .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_legacy_data_once_without_modifying_source() {
        let root =
            std::env::temp_dir().join(format!("resumer-legacy-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let legacy = root.join("com.reseumer.desktop");
        let target = root.join("com.reseumer.desktop.nsh");
        std::fs::create_dir_all(legacy.join("knowledge/wiki")).unwrap();
        std::fs::write(legacy.join("reseumer.db"), b"legacy-db").unwrap();
        std::fs::write(legacy.join("reseumer.db-wal"), b"legacy-wal").unwrap();
        std::fs::write(legacy.join("knowledge/wiki/note.md"), b"# hello").unwrap();
        std::fs::write(legacy.join(SETTINGS_FILE), b"{\"theme\":\"dark\"}").unwrap();

        assert!(migrate_legacy_dir(&legacy, &target).unwrap());
        assert_eq!(
            std::fs::read(target.join("reseumer.db")).unwrap(),
            b"legacy-db"
        );
        assert_eq!(
            std::fs::read(target.join("reseumer.db-wal")).unwrap(),
            b"legacy-wal"
        );
        assert_eq!(
            std::fs::read(target.join("knowledge/wiki/note.md")).unwrap(),
            b"# hello"
        );
        assert_eq!(
            std::fs::read(target.join(SETTINGS_FILE)).unwrap(),
            b"{\"theme\":\"dark\"}"
        );
        assert!(target.join(MIGRATED_MARKER).is_file());
        // 旧目录原样保留，不删除。
        assert!(legacy.join("reseumer.db").is_file());

        // 再次调用幂等跳过，不覆盖新目录里的修改。
        std::fs::write(target.join("reseumer.db"), b"new-db").unwrap();
        assert!(!migrate_legacy_dir(&legacy, &target).unwrap());
        assert_eq!(
            std::fs::read(target.join("reseumer.db")).unwrap(),
            b"new-db"
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn skips_migration_when_target_already_has_database() {
        let root = std::env::temp_dir().join(format!("resumer-legacy-skip-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let legacy = root.join("com.reseumer.desktop");
        let target = root.join("com.reseumer.desktop.nsh");
        std::fs::create_dir_all(&legacy).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(legacy.join("reseumer.db"), b"legacy-db").unwrap();
        std::fs::write(target.join("reseumer.db"), b"existing-db").unwrap();

        assert!(!migrate_legacy_dir(&legacy, &target).unwrap());
        assert_eq!(
            std::fs::read(target.join("reseumer.db")).unwrap(),
            b"existing-db"
        );

        let _ = std::fs::remove_dir_all(&root);
    }
}
