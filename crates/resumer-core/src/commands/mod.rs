pub mod ai;
pub mod backup;
pub mod chat;
pub mod document;
pub mod export;
pub mod interview;
pub mod journal;
pub mod knowledge;
pub mod resume;
pub mod user;

use std::path::PathBuf;

use serde::Serialize;
use serde_json::Value;

use crate::ai::provider::AIConfig;
use crate::host::Host;

#[derive(Debug, Serialize)]
pub struct CommandError {
    pub message: String,
}

impl From<rusqlite::Error> for CommandError {
    fn from(e: rusqlite::Error) -> Self {
        CommandError {
            message: e.to_string(),
        }
    }
}

impl From<String> for CommandError {
    fn from(s: String) -> Self {
        CommandError { message: s }
    }
}

/// 前端传来的 AI 配置：解析失败要报出来，而不是默认成空 Key 让用户去猜 401 的原因。
pub(crate) fn cfg_from(config: Value) -> Result<AIConfig, CommandError> {
    serde_json::from_value(config).map_err(|error| CommandError {
        message: format!("AI 配置无效: {error}"),
    })
}

impl From<CommandError> for String {
    fn from(error: CommandError) -> Self {
        error.message
    }
}

pub(crate) fn knowledge_root(app: &Host) -> Result<PathBuf, String> {
    crate::knowledge::ensure(&app.data_dir)
}

/// 流式输出的事件出口：转发给宿主。
pub(crate) fn emitter(app: &Host) -> impl Fn(&str, Value) + Send + Sync + '_ {
    move |event, payload| app.emit(event, payload)
}

pub mod recordings;

pub mod workspace;

pub mod knowledge_ai;

pub mod knowledge_wiki;

pub mod knowledge_files;

pub mod practice;

pub mod experiences;
pub mod note_reminder;
pub mod work_notes;

pub mod resume_workspace;
pub mod sag;
pub mod intake;

mod dispatch;
pub use dispatch::invoke;
