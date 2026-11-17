//! 随手记提醒的数据与时机判断。小窗、托盘与定时器由界面宿主负责：
//! 宿主定时调用 `note_reminder_claim`，领到提醒后自行显示小窗。
use super::{CommandError, knowledge_ai::err};
use crate::db::repo::note_reminder as repo;
use crate::host::Host;
use chrono::Local;
use serde_json::{Value, json};

pub fn note_reminder_get(app: &Host) -> Result<Value, CommandError> {
    let c = app.db.conn.lock().map_err(err)?;
    let (config, state) = repo::load(&c).map_err(err)?;
    let error = state
        .last_error
        .or_else(|| app.reminder_error.lock().ok().and_then(|e| e.clone()));
    Ok(json!({"config":config,"lastError":error}))
}
pub fn note_reminder_set(app: &Host, config: repo::Config) -> Result<(), CommandError> {
    let c = app.db.conn.lock().map_err(err)?;
    repo::configure(&c, &config).map_err(err)?;
    drop(c);
    if let Ok(mut error) = app.reminder_error.lock() {
        *error = None;
    }
    app.emit("note-reminder-changed", ());
    Ok(())
}
pub fn note_reminder_dismiss(app: &Host, action: String) -> Result<(), CommandError> {
    if !matches!(action.as_str(), "close" | "skip" | "snooze" | "saved") {
        return Err(err("未知提醒操作"));
    }
    if action != "close" {
        let c = app.db.conn.lock().map_err(err)?;
        let (config, mut state) = repo::load(&c).map_err(err)?;
        state.last_day = Some(Local::now().format("%Y-%m-%d").to_string());
        state.snooze_until = if action == "snooze" && config.enabled {
            Some(Local::now().timestamp() + 900)
        } else {
            None
        };
        repo::save_receipt(&c, &state).map_err(err)?;
    }
    Ok(())
}
fn has_started_experience(c: &rusqlite::Connection, today: &str) -> Result<bool, String> {
    c.query_row(
        "SELECT EXISTS(SELECT 1 FROM work_experiences WHERE current=1 AND started_on<=?1)",
        [today],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}
/// 定时检查：此刻是否该弹出提醒。`main_focused` 为主窗口可见且聚焦，
/// 用户正在 Resumer 里工作时不额外打扰。返回 true 即已领取，宿主应显示小窗。
pub fn note_reminder_claim(app: &Host, main_focused: bool) -> Result<bool, CommandError> {
    if main_focused {
        return Ok(false);
    }
    let c = app.db.conn.lock().map_err(err)?;
    if !has_started_experience(&c, &Local::now().format("%Y-%m-%d").to_string())? {
        return Ok(false);
    }
    let claimed = repo::claim(&c, Local::now())?;
    if claimed && let Ok(mut error) = app.reminder_error.lock() {
        *error = None;
    }
    Ok(claimed)
}
/// 宿主未能显示已领取的提醒：把原因留给设置页，并提示可重试。
pub fn note_reminder_failed(app: &Host, error: String) -> Result<(), CommandError> {
    let message = format!("桌面提醒没有打开：{error}。可点击“试一下”重试。");
    let saved = (|| -> Result<(), String> {
        let c = app.db.conn.lock().map_err(|e| e.to_string())?;
        let (_, mut state) = repo::load(&c)?;
        state.last_error = Some(message.clone());
        repo::save_receipt(&c, &state)
    })();
    // 落库本身失败时保留运行期可见的错误，不依赖同一条坏掉的写入路径。
    if let Err(write_error) = saved {
        log::error!("note reminder: {write_error}");
        if let Ok(mut slot) = app.reminder_error.lock() {
            *slot = Some(message);
        }
    }
    app.emit("note-reminder-changed", ());
    Ok(())
}

#[cfg(test)]
mod capture_gate_tests {
    use super::*;
    #[test]
    fn reminders_only_run_for_started_current_experiences() {
        let c = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::migrate::run(&c).unwrap();
        assert!(!has_started_experience(&c, "2026-11-02").unwrap());
        c.execute("INSERT INTO work_experiences(id,company,position,kind,started_on,current) VALUES('future','A','Intern','internship','2026-12-01',1),('ended','B','Designer','work','2025-01-01',0)", []).unwrap();
        assert!(!has_started_experience(&c, "2026-11-02").unwrap());
        c.execute(
            "UPDATE work_experiences SET started_on='2026-11-02' WHERE id='future'",
            [],
        )
        .unwrap();
        assert!(has_started_experience(&c, "2026-11-02").unwrap());
        c.execute(
            "UPDATE work_experiences SET current=0 WHERE id='future'",
            [],
        )
        .unwrap();
        assert!(!has_started_experience(&c, "2026-11-02").unwrap());
    }
}
