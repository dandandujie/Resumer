//! Resumer 的宿主无关核心。Tauri 与 nsh 两个宿主共用这一份实现，
//! 宿主只负责把数据目录、事件出口等平台能力作为参数传进来。

// 沿用原 crate 的约定：仓储与命令的参数数量由前端契约决定，不为此拆结构体。
#![allow(clippy::too_many_arguments)]

pub mod ai;
pub mod commands;
pub mod db;
pub mod export;
pub mod host;
pub mod import;
pub mod knowledge;

/// 向界面推送事件的出口：`(事件名, 载荷)`。由宿主提供，核心不关心事件如何送达。
pub type Emit<'a> = &'a (dyn Fn(&str, serde_json::Value) + Send + Sync);
