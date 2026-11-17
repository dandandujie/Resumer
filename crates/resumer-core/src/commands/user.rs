use crate::db::AppDb;
use crate::db::repo::user as repo;

pub fn ensure_user(db: &AppDb) -> Result<repo::User, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    repo::ensure_local_user(&conn).map_err(|e| e.to_string())
}
