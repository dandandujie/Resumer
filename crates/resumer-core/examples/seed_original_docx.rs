//! 给界面验收准备一份“原文档”简历：界面上没有新建这类简历的入口，它只来自旧版本留下的数据。
//!
//! 用法：`cargo run --example seed_original_docx -- <数据目录> <DOCX 文件>`，成功时打印新简历的 id。

use std::path::Path;

use resumer_core::{
    commands::{document, user},
    db::AppDb,
};

/// 与 host.rs 里应用数据库的文件名一致。
const DB_FILE: &str = "reseumer.db";

fn main() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (Some(data_dir), Some(file)) = (args.next(), args.next()) else {
        return Err("用法：seed_original_docx <数据目录> <DOCX 文件>".to_owned());
    };
    std::fs::create_dir_all(&data_dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    let db = AppDb::new(&Path::new(&data_dir).join(DB_FILE)).map_err(|e| e.to_string())?;
    let user = user::ensure_user(&db).map_err(String::from)?;
    let bytes = std::fs::read(&file).map_err(|e| format!("读取 {file} 失败: {e}"))?;
    let filename = Path::new(&file)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .ok_or("DOCX 路径没有文件名")?;
    let id = document::import_original_docx(&db, user.id, filename, bytes, None)
        .map_err(String::from)?;
    println!("{id}");
    Ok(())
}
