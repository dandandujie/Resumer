//! 界面可调用的命令：宿主无关的命令体，加上按名称分发的统一入口。
//! Tauri 命令与 nsh 导出都委托到这里，前端契约只在此处表达一次。

pub mod resume;
pub mod user;

use serde::Deserialize;
use serde_json::Value;

use crate::host::Host;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserArgs {
    user_id: String,
}

fn args<T: for<'de> Deserialize<'de>>(command: &str, value: Value) -> Result<T, String> {
    serde_json::from_value(value).map_err(|e| format!("{command} 参数无效: {e}"))
}

fn json<T: serde::Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

/// 按命令名执行；命令名与参数字段沿用原 Tauri 命令的约定。
pub fn invoke(host: &Host, command: &str, payload: Value) -> Result<Value, String> {
    match command {
        "ensure_user" => json(user::ensure_user(&host.db)?),
        "list_resumes" => {
            let UserArgs { user_id } = args(command, payload)?;
            json(resume::list_resumes(&host.db, &user_id)?)
        }
        _ => Err(format!("未知命令: {command}")),
    }
}
