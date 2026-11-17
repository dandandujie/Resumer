// 由 tools/gen_dispatch.py 生成，勿手改；命令清单见 commands.txt。
use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde_json::Value;

use super::*;
use crate::host::Host;

/// 取出一个参数；缺失的字段按 null 处理，与可选参数的约定一致。
fn arg<T: DeserializeOwned>(payload: &Value, name: &str) -> Result<T, String> {
    serde_json::from_value(payload.get(name).cloned().unwrap_or(Value::Null))
        .map_err(|e| format!("参数 {name} 无效: {e}"))
}

fn json<T: serde::Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

/// 按命令名执行；命令名与参数字段即界面调用时使用的约定。
pub async fn invoke(host: Arc<Host>, command: &str, payload: Value) -> Result<Value, String> {
    match command {
        "experiences_list" => json(experiences::experiences_list(&host.db).map_err(String::from)?),
        "experiences_save" => json(
            experiences::experiences_save(&host.db, arg(&payload, "experience")?)
                .map_err(String::from)?,
        ),
        "experiences_assign" => json(
            experiences::experiences_assign(
                &host.db,
                arg(&payload, "ids")?,
                arg(&payload, "experienceId")?,
            )
            .map_err(String::from)?,
        ),
        "note_reminder_get" => json(note_reminder::note_reminder_get(&host).map_err(String::from)?),
        "note_reminder_set" => json(
            note_reminder::note_reminder_set(&host, arg(&payload, "config")?)
                .map_err(String::from)?,
        ),
        "note_reminder_dismiss" => json(
            note_reminder::note_reminder_dismiss(&host, arg(&payload, "action")?)
                .map_err(String::from)?,
        ),
        "work_notes_list" => json(
            work_notes::work_notes_list(
                &host.db,
                arg(&payload, "query")?,
                arg(&payload, "context")?,
                arg(&payload, "offset")?,
                arg(&payload, "experienceId")?,
            )
            .map_err(String::from)?,
        ),
        "work_notes_contexts" => {
            json(work_notes::work_notes_contexts(&host.db).map_err(String::from)?)
        }
        "work_notes_save" => json(
            work_notes::work_notes_save(
                &host.db,
                arg(&payload, "note")?,
                arg(&payload, "expectedRevision")?,
            )
            .map_err(String::from)?,
        ),
        "work_notes_delete" => json(
            work_notes::work_notes_delete(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "expectedRevision")?,
            )
            .map_err(String::from)?,
        ),
        "work_notes_analyze" => json(
            work_notes::work_notes_analyze(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "work_notes_compose" => json(
            work_notes::work_notes_compose(
                &host.db,
                arg(&payload, "ids")?,
                arg(&payload, "question")?,
                arg(&payload, "slot")?,
                arg(&payload, "experienceId")?,
                arg(&payload, "searchContext")?,
                arg(&payload, "searchQuery")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "work_notes_draft" => json(
            work_notes::work_notes_draft(&host.db, arg(&payload, "slot")?).map_err(String::from)?,
        ),
        "work_notes_validate" => json(
            work_notes::work_notes_validate(&host.db, arg(&payload, "sources")?)
                .map_err(String::from)?,
        ),
        "import_original_docx" => json(
            document::import_original_docx(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "filename")?,
                arg(&payload, "bytes")?,
                arg(&payload, "targetResumeId")?,
            )
            .map_err(String::from)?,
        ),
        "get_original_docx" => json(
            document::get_original_docx(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "versionId")?,
            )
            .map_err(String::from)?,
        ),
        "save_original_docx" => json(
            document::save_original_docx(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "revision")?,
                arg(&payload, "bytes")?,
            )
            .map_err(String::from)?,
        ),
        "export_original_docx" => json(
            document::export_original_docx(
                host.clone(),
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "resumeId")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "save_docx_copy" => json(
            document::save_docx_copy(
                host.clone(),
                arg(&payload, "filename")?,
                arg(&payload, "bytes")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "resume_workspace_list" => json(
            resume_workspace::resume_workspace_list(&host.db, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "resume_workspace_get" => json(
            resume_workspace::resume_workspace_get(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "resumeId")?,
            )
            .map_err(String::from)?,
        ),
        "resume_workspace_derive" => json(
            resume_workspace::resume_workspace_derive(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "request")?,
            )
            .map_err(String::from)?,
        ),
        "resume_workspace_update" => json(
            resume_workspace::resume_workspace_update(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "context")?,
            )
            .map_err(String::from)?,
        ),
        "list_resumes" => {
            json(resume::list_resumes(&host.db, arg(&payload, "userId")?).map_err(String::from)?)
        }
        "get_resume" => json(
            resume::get_resume(&host.db, arg(&payload, "id")?, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "create_resume" => json(
            resume::create_resume(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "title")?,
                arg(&payload, "template")?,
                arg(&payload, "language")?,
                arg(&payload, "themeConfig")?,
                arg(&payload, "sections")?,
            )
            .map_err(String::from)?,
        ),
        "update_resume" => {
            json(resume::update_resume(&host.db, arg(&payload, "payload")?).map_err(String::from)?)
        }
        "delete_resume" => json(
            resume::delete_resume(&host.db, arg(&payload, "id")?, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "duplicate_resume" => json(
            resume::duplicate_resume(&host.db, arg(&payload, "id")?, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "list_resume_versions" => json(
            resume::list_resume_versions(
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "userId")?,
            )
            .map_err(String::from)?,
        ),
        "get_resume_version" => json(
            resume::get_resume_version(&host.db, arg(&payload, "id")?, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "create_resume_version" => json(
            resume::create_resume_version(
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "userId")?,
                arg(&payload, "event")?,
                arg(&payload, "label")?,
            )
            .map_err(String::from)?,
        ),
        "restore_resume_version" => json(
            resume::restore_resume_version(
                &host.db,
                arg(&payload, "versionId")?,
                arg(&payload, "userId")?,
                arg(&payload, "label")?,
            )
            .map_err(String::from)?,
        ),
        "rename_resume_version" => json(
            resume::rename_resume_version(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "userId")?,
                arg(&payload, "name")?,
            )
            .map_err(String::from)?,
        ),
        "delete_resume_version" => json(
            resume::delete_resume_version(&host.db, arg(&payload, "id")?, arg(&payload, "userId")?)
                .map_err(String::from)?,
        ),
        "ensure_user" => json(user::ensure_user(&host.db).map_err(String::from)?),
        "get_settings" => {
            json(user::get_settings(&host.db, arg(&payload, "userId")?).map_err(String::from)?)
        }
        "update_settings" => json(
            user::update_settings(
                &host.db,
                arg(&payload, "userId")?,
                arg(&payload, "settings")?,
            )
            .map_err(String::from)?,
        ),
        "ai_list_models" => json(
            ai::ai_list_models(arg(&payload, "config")?)
                .await
                .map_err(String::from)?,
        ),
        "ai_test_connection" => json(
            ai::ai_test_connection(arg(&payload, "config")?)
                .await
                .map_err(String::from)?,
        ),
        "ai_test_search" => json(
            ai::ai_test_search(arg(&payload, "config")?)
                .await
                .map_err(String::from)?,
        ),
        "ai_grammar_check" => json(
            ai::ai_grammar_check(
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "language")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "ai_cover_letter" => json(
            ai::ai_cover_letter(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "jobDescription")?,
                arg(&payload, "company")?,
                arg(&payload, "role")?,
                arg(&payload, "style")?,
                arg(&payload, "language")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "ai_jd_analysis" => json(
            ai::ai_jd_analysis(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "jobDescription")?,
                arg(&payload, "company")?,
                arg(&payload, "role")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "ai_translate" => json(
            ai::ai_translate(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "targetLanguage")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "ai_generate_resume" => json(
            ai::ai_generate_resume(
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "userId")?,
                arg(&payload, "description")?,
                arg(&payload, "language")?,
                arg(&payload, "themeConfig")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "ai_fetch_github_repo" => json(
            ai::ai_fetch_github_repo(arg(&payload, "url")?)
                .await
                .map_err(String::from)?,
        ),
        "list_grammar_checks" => json(
            ai::list_grammar_checks(&host.db, arg(&payload, "resumeId")?)
                .await
                .map_err(String::from)?,
        ),
        "get_grammar_check" => json(
            ai::get_grammar_check(&host.db, arg(&payload, "id")?)
                .await
                .map_err(String::from)?,
        ),
        "delete_grammar_check" => json(
            ai::delete_grammar_check(&host.db, arg(&payload, "id")?)
                .await
                .map_err(String::from)?,
        ),
        "list_jd_analyses" => json(
            ai::list_jd_analyses(&host.db, arg(&payload, "resumeId")?)
                .await
                .map_err(String::from)?,
        ),
        "get_jd_analysis" => json(
            ai::get_jd_analysis(&host.db, arg(&payload, "id")?)
                .await
                .map_err(String::from)?,
        ),
        "delete_jd_analysis" => json(
            ai::delete_jd_analysis(&host.db, arg(&payload, "id")?)
                .await
                .map_err(String::from)?,
        ),
        "parse_resume_file" => json(
            ai::parse_resume_file(
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "userId")?,
                arg(&payload, "fileData")?,
                arg(&payload, "fileType")?,
                arg(&payload, "language")?,
                arg(&payload, "targetResumeId")?,
                arg(&payload, "themeConfig")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "list_chat_sessions" => json(
            chat::list_chat_sessions(&host.db, arg(&payload, "resumeId")?)
                .await
                .map_err(String::from)?,
        ),
        "get_chat_session" => json(
            chat::get_chat_session(&host.db, arg(&payload, "sessionId")?)
                .await
                .map_err(String::from)?,
        ),
        "list_chat_messages" => json(
            chat::list_chat_messages(
                &host.db,
                arg(&payload, "sessionId")?,
                arg(&payload, "limit")?,
                arg(&payload, "offset")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "create_chat_session" => json(
            chat::create_chat_session(
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "title")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "delete_chat_session" => json(
            chat::delete_chat_session(&host.db, arg(&payload, "sessionId")?)
                .await
                .map_err(String::from)?,
        ),
        "ai_chat" => json(
            chat::ai_chat(
                host.clone(),
                &host.db,
                arg(&payload, "streamId")?,
                arg(&payload, "config")?,
                arg(&payload, "messages")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "sessionId")?,
                arg(&payload, "draft")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "cancel_ai_stream" => {
            chat::cancel_ai_stream(arg(&payload, "streamId")?);
            Ok(Value::Null)
        }
        "truncate_chat_messages" => json(
            chat::truncate_chat_messages(
                &host.db,
                arg(&payload, "sessionId")?,
                arg(&payload, "messageId")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "interview_chat" => json(
            interview::interview_chat(
                host.clone(),
                &host.db,
                arg(&payload, "streamId")?,
                arg(&payload, "config")?,
                arg(&payload, "messages")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "company")?,
                arg(&payload, "role")?,
                arg(&payload, "jd")?,
                arg(&payload, "round")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "practice_list" => json(
            practice::practice_list(
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "applicationId")?,
            )
            .map_err(String::from)?,
        ),
        "practice_start" => json(
            practice::practice_start(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "resumeId")?,
                arg(&payload, "applicationId")?,
                arg(&payload, "context")?,
                arg(&payload, "target")?,
            )
            .map_err(String::from)?,
        ),
        "practice_step" => json(
            practice::practice_step(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "expectedRevision")?,
                arg(&payload, "requestId")?,
                arg(&payload, "action")?,
                arg(&payload, "answer")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "practice_finish" => json(
            practice::practice_finish(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "expectedRevision")?,
            )
            .map_err(String::from)?,
        ),
        "practice_summarize" => json(
            practice::practice_summarize(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "expectedRevision")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "practice_review_list" => json(
            practice::practice_review_list(&host.db, arg(&payload, "resumeId")?)
                .map_err(String::from)?,
        ),
        "practice_review_update" => json(
            practice::practice_review_update(
                &host.db,
                arg(&payload, "sessionId")?,
                arg(&payload, "index")?,
                arg(&payload, "status")?,
                arg(&payload, "note")?,
            )
            .map_err(String::from)?,
        ),
        "practice_wiki_prepare" => json(
            practice::practice_wiki_prepare(host.clone(), &host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "recording_list" => json(
            recordings::recording_list(&host.db, arg(&payload, "applicationId")?)
                .map_err(String::from)?,
        ),
        "recording_import" => json(
            recordings::recording_import(
                host.clone(),
                &host.db,
                arg(&payload, "applicationId")?,
                arg(&payload, "roundId")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "recording_save" => json(
            recordings::recording_save(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "transcript")?,
                arg(&payload, "roundId")?,
            )
            .map_err(String::from)?,
        ),
        "recording_open" => json(
            recordings::recording_open(host.clone(), &host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "recording_delete" => json(
            recordings::recording_delete(host.clone(), &host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "recording_transcribe" => json(
            recordings::recording_transcribe(
                host.clone(),
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "recording_publish" => json(
            recordings::recording_publish(host.clone(), &host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "intake_extract" => json(
            recordings::intake_extract(arg(&payload, "config")?, arg(&payload, "text")?)
                .await
                .map_err(String::from)?,
        ),
        "workspace_assist" => json(
            workspace::workspace_assist(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "scope")?,
                arg(&payload, "text")?,
                arg(&payload, "context")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "library_audio_state" => json(
            knowledge_ai::library_audio_state(&host.db, arg(&payload, "assetId")?)
                .map_err(String::from)?,
        ),
        "library_audio_save" => json(
            knowledge_ai::library_audio_save(
                &host.db,
                arg(&payload, "assetId")?,
                arg(&payload, "transcript")?,
            )
            .map_err(String::from)?,
        ),
        "library_audio_transcribe" => json(
            knowledge_ai::library_audio_transcribe(
                host.clone(),
                &host.db,
                arg(&payload, "assetId")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_distill_prepare" => json(
            knowledge_ai::knowledge_distill_prepare(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "sourceKind")?,
                arg(&payload, "sourceId")?,
                arg(&payload, "instructions")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_drafts" => json(knowledge_ai::knowledge_drafts(&host.db).map_err(String::from)?),
        "knowledge_discard_draft" => json(
            knowledge_ai::knowledge_discard_draft(&host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "knowledge_update_draft" => json(
            knowledge_ai::knowledge_update_draft(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "markdown")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_compile_prepare" => json(
            knowledge_wiki::knowledge_compile_prepare(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "collectionId")?,
                arg(&payload, "instructions")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_apply_draft" => json(
            knowledge_wiki::knowledge_apply_draft(
                host.clone(),
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "markdown")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_save_answer" => json(
            knowledge_wiki::knowledge_save_answer(
                host.clone(),
                &host.db,
                arg(&payload, "question")?,
                arg(&payload, "reply")?,
                arg(&payload, "citations")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_maintain_prepare" => json(
            knowledge_wiki::knowledge_maintain_prepare(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "instructions")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_open_vault" => {
            json(knowledge_wiki::knowledge_open_vault(host.clone()).map_err(String::from)?)
        }
        "knowledge_propose_edit" => json(
            knowledge_wiki::knowledge_propose_edit(
                host.clone(),
                &host.db,
                arg(&payload, "actions")?,
            )
            .map_err(String::from)?,
        ),
        "list_applications" => json(journal::list_applications(&host.db).map_err(String::from)?),
        "save_application" => json(
            journal::save_application(&host.db, arg(&payload, "application")?)
                .map_err(String::from)?,
        ),
        "commit_journal_plan" => json(
            journal::commit_journal_plan(&host.db, arg(&payload, "plan")?).map_err(String::from)?,
        ),
        "delete_application" => json(
            journal::delete_application(host.clone(), &host.db, arg(&payload, "id")?)
                .map_err(String::from)?,
        ),
        "import_legacy_journal" => json(
            journal::import_legacy_journal(
                &host.db,
                arg(&payload, "applications")?,
                arg(&payload, "mockInterviews")?,
            )
            .map_err(String::from)?,
        ),
        "list_mock_interviews" => {
            json(journal::list_mock_interviews(&host.db).map_err(String::from)?)
        }
        "create_mock_interview" => json(
            journal::create_mock_interview(&host.db, arg(&payload, "mock")?)
                .map_err(String::from)?,
        ),
        "delete_mock_interview" => json(
            journal::delete_mock_interview(&host.db, arg(&payload, "id")?).map_err(String::from)?,
        ),
        "export_pdf" => json(
            export::export_pdf(host.clone(), arg(&payload, "options")?)
                .await
                .map_err(String::from)?,
        ),
        "export_html" => json(
            export::export_html(host.clone(), arg(&payload, "options")?)
                .await
                .map_err(String::from)?,
        ),
        "export_txt" => json(
            export::export_txt(
                host.clone(),
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "filename")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "export_markdown" => json(
            export::export_markdown(
                host.clone(),
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "filename")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "export_json" => json(
            export::export_json(
                host.clone(),
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "filename")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "export_docx" => json(
            export::export_docx(
                host.clone(),
                &host.db,
                arg(&payload, "resumeId")?,
                arg(&payload, "filename")?,
                arg(&payload, "theme")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "backup_create" => json(
            backup::backup_create(host.clone(), &host.db, arg(&payload, "settings")?)
                .await
                .map_err(String::from)?,
        ),
        "backup_restore" => json(
            backup::backup_restore(host.clone(), &host.db, arg(&payload, "currentSettings")?)
                .await
                .map_err(String::from)?,
        ),
        "app_restart" => {
            backup::app_restart(host.clone());
            Ok(Value::Null)
        }
        "library_choose_files" => json(
            knowledge::library_choose_files(host.clone(), arg(&payload, "kind")?)
                .await
                .map_err(String::from)?,
        ),
        "library_release_picks" => {
            knowledge::library_release_picks(arg(&payload, "tokens")?);
            Ok(Value::Null)
        }
        "library_import_picked_file" => json(
            knowledge::library_import_picked_file(
                host.clone(),
                arg(&payload, "collectionId")?,
                arg(&payload, "token")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "library_collections" => {
            json(knowledge::library_collections(&host.db).map_err(String::from)?)
        }
        "library_put_collection" => json(
            knowledge::library_put_collection(
                &host.db,
                arg(&payload, "id")?,
                arg(&payload, "title")?,
                arg(&payload, "purpose")?,
                arg(&payload, "category")?,
                arg(&payload, "kind")?,
                arg(&payload, "enabled")?,
                arg(&payload, "tags")?,
            )
            .map_err(String::from)?,
        ),
        "library_assets" => json(
            knowledge::library_assets(&host.db, arg(&payload, "collectionId")?)
                .map_err(String::from)?,
        ),
        "library_import_file" => json(
            knowledge::library_import_file(
                host.clone(),
                arg(&payload, "collectionId")?,
                arg(&payload, "filename")?,
                arg(&payload, "bytes")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "library_read_asset" => json(
            knowledge::library_read_asset(
                &host.db,
                arg(&payload, "assetId")?,
                arg(&payload, "offset")?,
                arg(&payload, "limit")?,
            )
            .map_err(String::from)?,
        ),
        "library_search" => json(
            knowledge::library_search(
                &host.db,
                arg(&payload, "query")?,
                arg(&payload, "collectionId")?,
                arg(&payload, "category")?,
                arg(&payload, "kind")?,
                arg(&payload, "tags")?,
                arg(&payload, "tagMatch")?,
                arg(&payload, "untagged")?,
            )
            .map_err(String::from)?,
        ),
        "library_open_original" => json(
            knowledge::library_open_original(host.clone(), &host.db, arg(&payload, "assetId")?)
                .map_err(String::from)?,
        ),
        "knowledge_folders" => {
            json(knowledge_files::knowledge_folders(host.clone()).map_err(String::from)?)
        }
        "knowledge_create_folder" => json(
            knowledge_files::knowledge_create_folder(host.clone(), arg(&payload, "path")?)
                .map_err(String::from)?,
        ),
        "knowledge_update_properties" => json(
            knowledge_files::knowledge_update_properties(
                host.clone(),
                &host.db,
                arg(&payload, "path")?,
                arg(&payload, "title")?,
                arg(&payload, "tags")?,
                arg(&payload, "expected")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_open_file" => json(
            knowledge_files::knowledge_open_file(host.clone(), arg(&payload, "path")?)
                .map_err(String::from)?,
        ),
        "knowledge_list" => json(
            knowledge::knowledge_list(host.clone(), arg(&payload, "kind")?)
                .map_err(String::from)?,
        ),
        "knowledge_read" => json(
            knowledge::knowledge_read(host.clone(), arg(&payload, "path")?)
                .map_err(String::from)?,
        ),
        "knowledge_write" => json(
            knowledge::knowledge_write(
                host.clone(),
                &host.db,
                arg(&payload, "path")?,
                arg(&payload, "content")?,
                arg(&payload, "expected")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_create_page" => json(
            knowledge::knowledge_create_page(
                host.clone(),
                &host.db,
                arg(&payload, "path")?,
                arg(&payload, "title")?,
                arg(&payload, "kind")?,
                arg(&payload, "body")?,
                arg(&payload, "sources")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_search" => json(
            knowledge::knowledge_search(
                host.clone(),
                &host.db,
                arg(&payload, "query")?,
                arg(&payload, "kind")?,
                arg(&payload, "limit")?,
                arg(&payload, "expand")?,
            )
            .map_err(String::from)?,
        ),
        "knowledge_reindex" => {
            json(knowledge::knowledge_reindex(host.clone(), &host.db).map_err(String::from)?)
        }
        "knowledge_ingest_file" => json(
            knowledge::knowledge_ingest_file(
                host.clone(),
                &host.db,
                arg(&payload, "config")?,
                arg(&payload, "bytes")?,
                arg(&payload, "filename")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_graph" => json(knowledge::knowledge_graph(host.clone()).map_err(String::from)?),
        "knowledge_lint" => json(knowledge::knowledge_lint(host.clone()).map_err(String::from)?),
        "knowledge_reflect" => json(
            knowledge::knowledge_reflect(
                host.clone(),
                &host.db,
                arg(&payload, "applicationId")?,
                arg(&payload, "config")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_strategy_review" => json(
            knowledge::knowledge_strategy_review(host.clone(), &host.db, arg(&payload, "config")?)
                .await
                .map_err(String::from)?,
        ),
        "knowledge_interview_prep" => json(
            knowledge::knowledge_interview_prep(
                host.clone(),
                &host.db,
                arg(&payload, "applicationId")?,
                arg(&payload, "config")?,
                arg(&payload, "language")?,
            )
            .await
            .map_err(String::from)?,
        ),
        "knowledge_purpose" => {
            json(knowledge::knowledge_purpose(host.clone()).map_err(String::from)?)
        }
        "note_reminder_claim" => json(
            note_reminder::note_reminder_claim(&host, arg(&payload, "mainFocused")?)
                .map_err(String::from)?,
        ),
        "note_reminder_failed" => json(
            note_reminder::note_reminder_failed(&host, arg(&payload, "error")?)
                .map_err(String::from)?,
        ),
        _ => Err(format!("未知命令: {command}")),
    }
}
