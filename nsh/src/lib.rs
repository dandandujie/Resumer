//! Resumer 的 nsh 宿主：TSX 界面从 `resumer/native` 导入这里的导出，
//! 业务全部委托给 resumer-core。

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use nsh_core::{JsonValue, prelude::*};
use resumer_core::host::Host;

/// 切换完成前新版使用独立数据目录，不触碰 Tauri 版的正式数据。
const DATA_DIR_NAME: &str = "com.reseumer.desktop.nsh";
/// 指定数据目录（绝对路径），供测试与验收隔离数据。
const DATA_DIR_ENV: &str = "RESUMER_DATA_DIR";

#[native_module("resumer/native")]
fn native(registry: &mut Registry) {
    registry.module::<Core>();
}

fn data_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV) {
        return Ok(PathBuf::from(dir));
    }
    dirs::data_dir()
        .map(|dir| dir.join(DATA_DIR_NAME))
        .ok_or_else(|| "无法确定应用数据目录".to_owned())
}

/// 进程内唯一的核心实例；首次调用时打开，失败原因原样保留给每次调用。
fn host() -> Result<Arc<Host>, String> {
    static HOST: OnceLock<Result<Arc<Host>, String>> = OnceLock::new();
    HOST.get_or_init(|| data_dir().and_then(|dir| Host::open(&dir)).map(Arc::new))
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
    /// 命令在阻塞线程上执行，不占用引擎线程。
    pub async fn invoke(command: String, args: JsonValue) -> Result<JsonValue, String> {
        blocking(move || resumer_core::commands::invoke(&*host()?, &command, args))
            .await
            .map_err(|e| e.to_string())?
    }
}
