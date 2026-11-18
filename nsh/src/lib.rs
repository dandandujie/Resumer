//! Resumer 的 nsh 宿主：TSX 界面从 `resumer/native` 导入这里的导出，
//! 业务全部委托给 resumer-core，这里只提供数据目录、文件对话框与事件通道。

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use nsh_core::{JsonValue, prelude::*};
use resumer_core::host::{Host, Platform};
use serde_json::json;
use tokio::sync::{Mutex, mpsc};

/// 切换完成前新版使用独立数据目录，不触碰 Tauri 版的正式数据。
const DATA_DIR_NAME: &str = "com.reseumer.desktop.nsh";
/// 指定数据目录（绝对路径），供测试与验收隔离数据。
const DATA_DIR_ENV: &str = "RESUMER_DATA_DIR";
/// 由界面执行的重启请求，见 lib/api.ts。
const RESTART_EVENT: &str = "app-restart";

#[native_module("resumer/native")]
fn native(registry: &mut Registry) {
    registry.module::<Core>().module::<Settings>();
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

    fn open_path(&self, path: &Path) -> Result<(), String> {
        open::that(path).map_err(|e| e.to_string())
    }

    fn restart(&self) {
        self.emit(RESTART_EVENT, JsonValue::Null);
    }
}

fn data_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV) {
        return Ok(PathBuf::from(dir));
    }
    dirs::data_dir()
        .map(|dir| dir.join(DATA_DIR_NAME))
        .ok_or_else(|| "无法确定应用数据目录".to_owned())
}

/// 可嵌入导出文件的字体：打包后在可执行文件旁的资源里，开发时在核心 crate 下。
fn fonts_dir() -> Option<PathBuf> {
    let bundled = std::env::current_exe().ok().and_then(|exe| {
        let dir = exe.parent()?;
        [dir.join("../Resources/fonts"), dir.join("fonts")]
            .into_iter()
            .find(|fonts| fonts.is_dir())
    });
    bundled.or_else(|| {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/resumer-core/fonts");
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
