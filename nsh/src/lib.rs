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
    registry.module::<Core>();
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
