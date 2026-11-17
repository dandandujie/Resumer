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
use tauri::{AppHandle, Emitter, Manager};

use crate::ai::provider::AIConfig;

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

/// 知识库根目录：Tauri 解析应用数据目录，其余交给核心。
pub(crate) fn knowledge_root(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    crate::knowledge::ensure(&data_dir)
}

/// 核心推送事件的出口：转发到 Tauri 事件总线。
pub(crate) fn emitter(app: &AppHandle) -> impl Fn(&str, Value) + Send + Sync + '_ {
    move |event, payload| {
        let _ = app.emit(event, payload);
    }
}

pub mod lifecycle;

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
