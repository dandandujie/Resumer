use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AIConfig {
    pub provider: String,
    pub api_key: String,
    #[serde(alias = "baseURL")]
    pub base_url: String,
    pub model: String,
    /// off | native | free | bing | google | baidu | tavily | grok | doubao | deepseek | deepseek-api
    #[serde(default)]
    pub web_search_mode: String,
    #[serde(default)]
    pub tavily_api_key: String,
    #[serde(default)]
    pub grok_api_key: String,
    #[serde(default)]
    pub grok_base_url: String,
    #[serde(default)]
    pub grok_model: String,
    #[serde(default)]
    pub doubao_api_key: String,
    #[serde(default)]
    pub doubao_base_url: String,
    #[serde(default)]
    pub doubao_model: String,
    #[serde(default)]
    pub deepseek_api_key: String,
    #[serde(default)]
    pub deepseek_base_url: String,
    #[serde(default)]
    pub deepseek_model: String,
    #[serde(default)]
    pub deepseek_search_url: String,
}

impl Default for AIConfig {
    fn default() -> Self {
        Self {
            provider: "openai".into(),
            api_key: String::new(),
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o".into(),
            web_search_mode: "off".into(),
            tavily_api_key: String::new(),
            grok_api_key: String::new(),
            grok_base_url: String::new(),
            grok_model: String::new(),
            doubao_api_key: String::new(),
            doubao_base_url: String::new(),
            doubao_model: String::new(),
            deepseek_api_key: String::new(),
            deepseek_base_url: String::new(),
            deepseek_model: String::new(),
            deepseek_search_url: String::new(),
        }
    }
}

#[derive(Debug, Error)]
pub enum ProviderError {
    #[error("API key is required. Please configure it in Settings.")]
    MissingApiKey,
    #[error("HTTP error: {0}")]
    Http(reqwest::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("AI error: {0}")]
    Api(String),
    #[error("Parse error: {0}")]
    Parse(String),
}

impl From<reqwest::Error> for ProviderError {
    fn from(error: reqwest::Error) -> Self {
        // Gemini 等渠道会把 Key 放在查询参数里，错误不应携带请求 URL。
        Self::Http(error.without_url())
    }
}

pub fn api_error(status: reqwest::StatusCode, body: &str, config: &AIConfig) -> ProviderError {
    let mut message = body.to_owned();
    for key in [
        &config.api_key,
        &config.tavily_api_key,
        &config.grok_api_key,
        &config.doubao_api_key,
        &config.deepseek_api_key,
    ] {
        if !key.is_empty() {
            message = message.replace(key, "[已隐藏]");
            message = message.replace(urlencoding::encode(key).as_ref(), "[已隐藏]");
        }
    }
    // 部分服务商只回显 Key 的首尾片段，不能仅靠完整字符串替换。
    let echoed = regex::Regex::new(r"(?i)(incorrect api key provided:\s*)[^\s]+")
        .expect("固定的凭据回显规则");
    message = echoed.replace_all(&message, "${1}[已隐藏]").into_owned();
    ProviderError::Api(format!("{status} {message}"))
}

impl serde::Serialize for ProviderError {
    fn serialize<S: serde::Serializer>(&self, ser: S) -> Result<S::Ok, S::Error> {
        ser.serialize_str(&self.to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

pub struct GenerateRequest<'a> {
    pub config: &'a AIConfig,
    pub system: Option<&'a str>,
    pub messages: &'a [ChatMessage],
    pub tools: Option<&'a [ToolSpec]>,
    pub json_mode: bool,
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Default)]
pub struct GenerateResponse {
    pub text: String,
    // Populated by all provider parsers for wire-format parity; only the
    // streaming path consumes tool calls today.
    #[allow(dead_code)]
    pub tool_calls: Vec<ToolCall>,
}

pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("reseumer/", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub async fn generate(req: GenerateRequest<'_>) -> Result<GenerateResponse, ProviderError> {
    if req.config.api_key.is_empty() {
        return Err(ProviderError::MissingApiKey);
    }

    match req.config.provider.as_str() {
        "anthropic" => generate_anthropic(req).await,
        "gemini" => generate_gemini(req).await,
        _ => {
            if req.config.model.to_ascii_lowercase().contains("codex") {
                match generate_openai_responses(&req).await {
                    Ok(res) => Ok(res),
                    Err(err) => {
                        log::warn!(
                            "responses API unavailable ({err}); falling back to chat/completions"
                        );
                        generate_openai(req).await
                    }
                }
            } else {
                generate_openai(req).await
            }
        }
    }
}

/// OpenAI Responses API (`/responses`)：Codex 系列模型原生协议。
async fn generate_openai_responses(
    req: &GenerateRequest<'_>,
) -> Result<GenerateResponse, ProviderError> {
    let client = http_client();
    let url = format!("{}/responses", req.config.base_url.trim_end_matches('/'));
    let input: Vec<Value> = req
        .messages
        .iter()
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();
    let mut body = json!({
        "model": req.config.model,
        "input": input,
        "store": false,
    });
    if let Some(sys) = req.system
        && !sys.is_empty()
    {
        body["instructions"] = json!(sys);
    }
    if let Some(max) = req.max_tokens {
        body["max_output_tokens"] = json!(max);
    }
    if let Some(tools) = req.tools
        && !tools.is_empty()
    {
        body["tools"] = json!(
            tools
                .iter()
                .map(|t| json!({
                    "type": "function",
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters,
                }))
                .collect::<Vec<_>>()
        );
    }
    let res = client
        .post(&url)
        .bearer_auth(&req.config.api_key)
        .json(&body)
        .send()
        .await?;
    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(api_error(status, &txt, req.config));
    }
    let data: Value = res.json().await?;
    let mut text = String::new();
    let mut tool_calls = Vec::new();
    if let Some(output_text) = data.get("output_text").and_then(Value::as_str) {
        text.push_str(output_text);
    }
    if let Some(outputs) = data.get("output").and_then(Value::as_array) {
        for item in outputs {
            match item.get("type").and_then(Value::as_str) {
                Some("message") if text.is_empty() => {
                    if let Some(parts) = item.get("content").and_then(Value::as_array) {
                        for p in parts {
                            if let Some(t) = p.get("text").and_then(Value::as_str) {
                                text.push_str(t);
                            }
                        }
                    }
                }
                Some("function_call") => {
                    let id = item
                        .get("call_id")
                        .or_else(|| item.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let name = item
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let args_str = item.get("arguments").and_then(Value::as_str).unwrap_or("{}");
                    let arguments = serde_json::from_str(args_str)
                        .unwrap_or(Value::Object(Default::default()));
                    tool_calls.push(ToolCall {
                        id,
                        name,
                        arguments,
                    });
                }
                _ => {}
            }
        }
    }
    Ok(GenerateResponse { text, tool_calls })
}

async fn generate_openai(req: GenerateRequest<'_>) -> Result<GenerateResponse, ProviderError> {
    let client = http_client();
    let url = format!(
        "{}/chat/completions",
        req.config.base_url.trim_end_matches('/')
    );

    let mut messages: Vec<Value> = Vec::new();
    if let Some(sys) = req.system {
        messages.push(json!({ "role": "system", "content": sys }));
    }
    for m in req.messages {
        messages.push(json!({ "role": m.role, "content": m.content }));
    }

    let mut body = json!({
        "model": req.config.model,
        "messages": messages,
        "stream": false,
    });

    if let Some(max) = req.max_tokens {
        body["max_tokens"] = json!(max);
    }

    if req.json_mode {
        body["response_format"] = json!({ "type": "json_object" });
    }

    if let Some(tools) = req.tools
        && !tools.is_empty()
    {
        body["tools"] = json!(
            tools
                .iter()
                .map(|t| json!({
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters,
                    }
                }))
                .collect::<Vec<_>>()
        );
    }

    let res = client
        .post(&url)
        .bearer_auth(&req.config.api_key)
        .json(&body)
        .send()
        .await?;

    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(api_error(status, &txt, req.config));
    }

    let data: Value = res.json().await?;
    let choice = data
        .get("choices")
        .and_then(|c| c.get(0))
        .ok_or_else(|| ProviderError::Parse("no choices".into()))?;
    let msg = choice.get("message").cloned().unwrap_or(Value::Null);
    let text = msg
        .get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mut tool_calls = Vec::new();
    if let Some(tcs) = msg.get("tool_calls").and_then(|v| v.as_array()) {
        for tc in tcs {
            let id = tc
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let func = tc.get("function").cloned().unwrap_or(Value::Null);
            let name = func
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let args_str = func
                .get("arguments")
                .and_then(|v| v.as_str())
                .unwrap_or("{}");
            let arguments =
                serde_json::from_str(args_str).unwrap_or(Value::Object(Default::default()));
            tool_calls.push(ToolCall {
                id,
                name,
                arguments,
            });
        }
    }

    Ok(GenerateResponse { text, tool_calls })
}

async fn generate_anthropic(req: GenerateRequest<'_>) -> Result<GenerateResponse, ProviderError> {
    let client = http_client();
    let url = format!(
        "{}/v1/messages",
        req.config
            .base_url
            .trim_end_matches('/')
            .trim_end_matches("/v1")
    );

    let mut body = json!({
        "model": req.config.model,
        "max_tokens": req.max_tokens.unwrap_or(4096),
        "messages": req.messages.iter().map(|m| json!({ "role": m.role, "content": m.content })).collect::<Vec<_>>(),
    });

    if let Some(sys) = req.system {
        body["system"] = json!(sys);
    }

    if let Some(tools) = req.tools
        && !tools.is_empty()
    {
        body["tools"] = json!(
            tools
                .iter()
                .map(|t| json!({
                    "name": t.name,
                    "description": t.description,
                    "input_schema": t.parameters,
                }))
                .collect::<Vec<_>>()
        );
    }

    let res = client
        .post(&url)
        .header("x-api-key", &req.config.api_key)
        .header("anthropic-version", "2023-06-01")
        .header("content-type", "application/json")
        .json(&body)
        .send()
        .await?;

    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(api_error(status, &txt, req.config));
    }

    let data: Value = res.json().await?;
    let content = data
        .get("content")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut text = String::new();
    let mut tool_calls = Vec::new();

    for part in content {
        match part.get("type").and_then(|v| v.as_str()) {
            Some("text") => {
                if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
                    text.push_str(t);
                }
            }
            Some("tool_use") => {
                let id = part
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let name = part
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let arguments = part
                    .get("input")
                    .cloned()
                    .unwrap_or(Value::Object(Default::default()));
                tool_calls.push(ToolCall {
                    id,
                    name,
                    arguments,
                });
            }
            _ => {}
        }
    }

    Ok(GenerateResponse { text, tool_calls })
}

async fn generate_gemini(req: GenerateRequest<'_>) -> Result<GenerateResponse, ProviderError> {
    let client = http_client();
    let base = req.config.base_url.trim_end_matches('/');
    let url = format!(
        "{}/models/{}:generateContent?key={}",
        base,
        req.config.model,
        urlencoding::encode(&req.config.api_key)
    );

    let mut contents: Vec<Value> = Vec::new();
    for m in req.messages {
        let role = if m.role == "assistant" {
            "model"
        } else {
            "user"
        };
        contents.push(json!({ "role": role, "parts": [{ "text": m.content }] }));
    }

    let mut body = json!({ "contents": contents });
    if let Some(sys) = req.system {
        body["systemInstruction"] = json!({ "parts": [{ "text": sys }] });
    }
    if let Some(max) = req.max_tokens {
        body["generationConfig"] = json!({ "maxOutputTokens": max });
    }
    if req.json_mode {
        let mut gc = body.get("generationConfig").cloned().unwrap_or(json!({}));
        gc["responseMimeType"] = json!("application/json");
        body["generationConfig"] = gc;
    }

    if let Some(tools) = req.tools
        && !tools.is_empty()
    {
        body["tools"] = json!([{
            "functionDeclarations": tools.iter().map(|t| json!({
                "name": t.name,
                "description": t.description,
                "parameters": t.parameters,
            })).collect::<Vec<_>>()
        }]);
    }

    let res = client.post(&url).json(&body).send().await?;

    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(api_error(status, &txt, req.config));
    }

    let data: Value = res.json().await?;
    let mut text = String::new();
    let mut tool_calls = Vec::new();

    if let Some(candidates) = data.get("candidates").and_then(|v| v.as_array())
        && let Some(first) = candidates.first()
        && let Some(parts) = first.pointer("/content/parts").and_then(|v| v.as_array())
    {
        for part in parts {
            if let Some(t) = part.get("text").and_then(|v| v.as_str()) {
                text.push_str(t);
            }
            if let Some(fc) = part.get("functionCall") {
                let name = fc
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let arguments = fc
                    .get("args")
                    .cloned()
                    .unwrap_or(Value::Object(Default::default()));
                tool_calls.push(ToolCall {
                    id: uuid::Uuid::new_v4().to_string(),
                    name,
                    arguments,
                });
            }
        }
    }

    Ok(GenerateResponse { text, tool_calls })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiModel {
    pub id: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConnectionTest {
    pub provider: String,
    pub current_model: String,
    pub current_model_available: bool,
    pub model_count: usize,
    pub models: Vec<AiModel>,
}

pub async fn list_models(config: &AIConfig) -> Result<Vec<AiModel>, ProviderError> {
    if config.api_key.is_empty() {
        return Err(ProviderError::MissingApiKey);
    }
    let client = http_client();

    match config.provider.as_str() {
        "anthropic" => {
            let url = format!(
                "{}/v1/models",
                config
                    .base_url
                    .trim_end_matches('/')
                    .trim_end_matches("/v1")
            );
            let res = client
                .get(&url)
                .header("x-api-key", &config.api_key)
                .header("anthropic-version", "2023-06-01")
                .send()
                .await?;
            if !res.status().is_success() {
                let status = res.status();
                let txt = res.text().await.unwrap_or_default();
                return Err(api_error(status, &txt, config));
            }
            let data: Value = res.json().await?;
            let mut out = Vec::new();
            if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                for m in arr {
                    if let Some(id) = m.get("id").and_then(|v| v.as_str()) {
                        let label = m
                            .get("display_name")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        out.push(AiModel {
                            id: id.to_string(),
                            label,
                        });
                    }
                }
            }
            Ok(out)
        }
        "gemini" => {
            let url = format!(
                "{}/models?key={}",
                config.base_url.trim_end_matches('/'),
                urlencoding::encode(&config.api_key)
            );
            let res = client.get(&url).send().await?;
            if !res.status().is_success() {
                let status = res.status();
                let txt = res.text().await.unwrap_or_default();
                return Err(api_error(status, &txt, config));
            }
            let data: Value = res.json().await?;
            let mut out = Vec::new();
            if let Some(arr) = data.get("models").and_then(|v| v.as_array()) {
                for m in arr {
                    if let Some(name) = m.get("name").and_then(|v| v.as_str()) {
                        let id = name.strip_prefix("models/").unwrap_or(name).to_string();
                        let label = m
                            .get("displayName")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        out.push(AiModel { id, label });
                    }
                }
            }
            Ok(out)
        }
        _ => {
            let url = format!("{}/models", config.base_url.trim_end_matches('/'));
            let res = client.get(&url).bearer_auth(&config.api_key).send().await?;
            if !res.status().is_success() {
                let status = res.status();
                let txt = res.text().await.unwrap_or_default();
                return Err(api_error(status, &txt, config));
            }
            let data: Value = res.json().await?;
            let mut out = Vec::new();
            if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                for m in arr {
                    if let Some(id) = m.get("id").and_then(|v| v.as_str()) {
                        out.push(AiModel {
                            id: id.to_string(),
                            label: None,
                        });
                    }
                }
            }
            Ok(out)
        }
    }
}

pub async fn test_connection(config: &AIConfig) -> Result<AiConnectionTest, ProviderError> {
    let models = list_models(config).await?;
    let current_model = config.model.clone();
    let current_model_available = if current_model.is_empty() {
        false
    } else {
        models.iter().any(|model| model.id == current_model)
    };

    Ok(AiConnectionTest {
        provider: config.provider.clone(),
        current_model,
        current_model_available,
        model_count: models.len(),
        models,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiQuotaWindow {
    pub label: String,
    pub used_percent: Option<f64>,
    pub value_text: String,
    pub reset_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiQuotaInfo {
    pub supported: bool,
    pub provider_label: String,
    pub summary: String,
    pub windows: Vec<AiQuotaWindow>,
    pub note: Option<String>,
}

fn num_at(v: &Value, keys: &[&str]) -> Option<f64> {
    for k in keys {
        if let Some(val) = v.get(*k) {
            if let Some(f) = val.as_f64() {
                return Some(f);
            }
            if let Some(s) = val.as_str()
                && let Ok(f) = s.trim().parse::<f64>()
            {
                return Some(f);
            }
        }
    }
    None
}

fn str_at(v: &Value, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(s) = v.get(*k).and_then(Value::as_str)
            && !s.trim().is_empty()
        {
            return Some(s.trim().to_string());
        }
    }
    None
}

fn parse_opencode_go_usage(data: &Value) -> AiQuotaInfo {
    let root = data.get("data").unwrap_or(data);
    let specs = [
        ("5 小时窗口", &["rolling", "fiveHour", "five_hour", "5h", "short"][..]),
        ("本周额度", &["weekly", "week", "7d"][..]),
        ("本月额度", &["monthly", "month", "30d"][..]),
    ];
    let mut windows = Vec::new();
    let mut summary_parts = Vec::new();

    for (label, keys) in specs {
        let Some(obj) = keys.iter().find_map(|k| root.get(*k)).filter(|v| v.is_object()) else {
            continue;
        };
        let mut pct = num_at(
            obj,
            &["percent", "usedPercent", "used_percent", "usagePercent", "usage_percent"],
        );
        if pct.is_none()
            && let (Some(used), Some(limit)) = (
                num_at(obj, &["used", "usage", "spent"]),
                num_at(obj, &["limit", "quota", "total", "max"]),
            )
            && limit > 0.0
        {
            pct = Some((used / limit) * 100.0);
        }
        let pct = pct.map(|p| p.clamp(0.0, 100.0));
        // 上游在 percent == 0 时会返回占位 resetsAt，此时忽略重置时间
        let reset_at = if pct.is_some_and(|p| p <= 0.01) {
            None
        } else {
            str_at(obj, &["resetsAt", "resetAt", "reset_at", "resets_at"])
        };
        if let Some(p) = pct {
            let rounded = (p * 10.0).round() / 10.0;
            let display_pct = rounded.round() as u32;
            let remain_pct = 100u32.saturating_sub(display_pct);
            let short_label = match label {
                "5 小时窗口" => "5h",
                "本周额度" => "周",
                _ => "月",
            };
            summary_parts.push(format!("{short_label} 已用 {display_pct}%"));
            windows.push(AiQuotaWindow {
                label: label.into(),
                used_percent: Some(rounded),
                value_text: format!("已用 {display_pct}%（剩余 {remain_pct}%）"),
                reset_at,
            });
        }
    }

    if windows.is_empty() {
        return AiQuotaInfo {
            supported: true,
            provider_label: "OpenCode Go".into(),
            summary: "已连接 OpenCode Go，暂未解析到窗口额度字段".into(),
            windows,
            note: Some("可在 opencode.ai/console/go 查看完整账单".into()),
        };
    }

    AiQuotaInfo {
        supported: true,
        provider_label: "OpenCode Go".into(),
        summary: summary_parts.join(" · "),
        windows,
        note: None,
    }
}

fn parse_deepseek_balance(data: &Value) -> AiQuotaInfo {
    let mut windows = Vec::new();
    let mut parts = Vec::new();
    if let Some(infos) = data.get("balance_infos").and_then(Value::as_array) {
        for info in infos {
            let currency = info.get("currency").and_then(Value::as_str).unwrap_or("CNY");
            let sym = if currency == "USD" { "$" } else { "¥" };
            let total = info.get("total_balance").and_then(Value::as_str).unwrap_or("0");
            let granted = info.get("granted_balance").and_then(Value::as_str).unwrap_or("0");
            let topped = info.get("topped_up_balance").and_then(Value::as_str).unwrap_or("0");
            parts.push(format!("可用 {sym}{total}"));
            windows.push(AiQuotaWindow {
                label: format!("DeepSeek 余额 ({currency})"),
                used_percent: None,
                value_text: format!("{sym}{total}（充值 {sym}{topped} + 赠金 {sym}{granted}）"),
                reset_at: None,
            });
        }
    }
    AiQuotaInfo {
        supported: true,
        provider_label: "DeepSeek".into(),
        summary: if parts.is_empty() {
            "已查询 DeepSeek 余额".into()
        } else {
            parts.join(" · ")
        },
        windows,
        note: None,
    }
}

fn parse_openrouter_key(data: &Value) -> AiQuotaInfo {
    let root = data.get("data").unwrap_or(data);
    let usage = num_at(root, &["usage"]).unwrap_or(0.0);
    let limit = num_at(root, &["limit"]);
    let remaining = num_at(root, &["limit_remaining"]);
    let is_free = root
        .get("is_free_tier")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let mut windows = Vec::new();
    let summary = if let Some(lim) = limit.filter(|l| *l > 0.0) {
        let pct = ((usage / lim) * 100.0).clamp(0.0, 100.0);
        let rem = remaining.unwrap_or((lim - usage).max(0.0));
        windows.push(AiQuotaWindow {
            label: "OpenRouter 额度".into(),
            used_percent: Some((pct * 10.0).round() / 10.0),
            value_text: format!("已用 ${usage:.2} / ${lim:.2}（剩余 ${rem:.2}）"),
            reset_at: None,
        });
        format!("已用 ${usage:.2} / ${lim:.2}（剩余 ${rem:.2}）")
    } else {
        windows.push(AiQuotaWindow {
            label: "OpenRouter 累计用量".into(),
            used_percent: None,
            value_text: format!(
                "已用 ${usage:.4}{}",
                if is_free { " · 免费层" } else { " · 无上限 Key" }
            ),
            reset_at: None,
        });
        format!("累计已用 ${usage:.4}")
    };
    AiQuotaInfo {
        supported: true,
        provider_label: "OpenRouter".into(),
        summary,
        windows,
        note: None,
    }
}

fn origin_of(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .map(|u| u.origin().ascii_serialization())
        .unwrap_or_else(|| url.trim_end_matches('/').to_string())
}

/// 查询当前 AI 订阅 / 渠道的额度或余额信息（仅对提供官方 API 的服务发起请求）。
pub async fn fetch_quota(config: &AIConfig) -> Result<AiQuotaInfo, ProviderError> {
    if config.api_key.trim().is_empty() {
        return Err(ProviderError::MissingApiKey);
    }
    let base = config.base_url.trim().trim_end_matches('/');
    let lower = base.to_lowercase();
    let client = http_client();

    if lower.contains("opencode.ai/zen/go") || lower.contains("opencode.ai/go") {
        let url = "https://opencode.ai/zen/go/v1/usage";
        let res = client.get(url).bearer_auth(&config.api_key).send().await?;
        if !res.status().is_success() {
            let status = res.status();
            let txt = res.text().await.unwrap_or_default();
            return Err(api_error(status, &txt, config));
        }
        let data: Value = res.json().await?;
        return Ok(parse_opencode_go_usage(&data));
    }

    if lower.contains("api.deepseek.com") {
        let url = "https://api.deepseek.com/user/balance";
        let res = client.get(url).bearer_auth(&config.api_key).send().await?;
        if !res.status().is_success() {
            let status = res.status();
            let txt = res.text().await.unwrap_or_default();
            return Err(api_error(status, &txt, config));
        }
        let data: Value = res.json().await?;
        return Ok(parse_deepseek_balance(&data));
    }

    if lower.contains("openrouter.ai") {
        let url = "https://openrouter.ai/api/v1/key";
        let res = client.get(url).bearer_auth(&config.api_key).send().await?;
        if !res.status().is_success() {
            let status = res.status();
            let txt = res.text().await.unwrap_or_default();
            return Err(api_error(status, &txt, config));
        }
        let data: Value = res.json().await?;
        return Ok(parse_openrouter_key(&data));
    }

    if lower.contains("api.moonshot.cn") || lower.contains("api.moonshot.ai") {
        let url = format!("{}/v1/users/me/balance", origin_of(base));
        let res = client.get(&url).bearer_auth(&config.api_key).send().await?;
        if !res.status().is_success() {
            let status = res.status();
            let txt = res.text().await.unwrap_or_default();
            return Err(api_error(status, &txt, config));
        }
        let data: Value = res.json().await?;
        let root = data.get("data").unwrap_or(&data);
        let avail = num_at(root, &["available_balance"]).unwrap_or(0.0);
        let cash = num_at(root, &["cash_balance"]).unwrap_or(0.0);
        let voucher = num_at(root, &["voucher_balance"]).unwrap_or(0.0);
        let sym = if lower.contains(".ai") { "$" } else { "¥" };
        return Ok(AiQuotaInfo {
            supported: true,
            provider_label: "Moonshot (Kimi)".into(),
            summary: format!("可用余额 {sym}{avail:.2}"),
            windows: vec![AiQuotaWindow {
                label: "Kimi 账户余额".into(),
                used_percent: None,
                value_text: format!("{sym}{avail:.2}（现金 {sym}{cash:.2} + 代金券 {sym}{voucher:.2}）"),
                reset_at: None,
            }],
            note: None,
        });
    }

    if lower.contains("siliconflow.") {
        let url = format!("{}/v1/user/info", origin_of(base));
        let res = client.get(&url).bearer_auth(&config.api_key).send().await?;
        if !res.status().is_success() {
            let status = res.status();
            let txt = res.text().await.unwrap_or_default();
            return Err(api_error(status, &txt, config));
        }
        let data: Value = res.json().await?;
        let root = data.get("data").unwrap_or(&data);
        let total = num_at(root, &["totalBalance", "balance"]).unwrap_or(0.0);
        let charge = num_at(root, &["chargeBalance"]).unwrap_or(0.0);
        return Ok(AiQuotaInfo {
            supported: true,
            provider_label: "硅基流动".into(),
            summary: format!("总余额 ¥{total:.2}"),
            windows: vec![AiQuotaWindow {
                label: "硅基流动余额".into(),
                used_percent: None,
                value_text: format!("总余额 ¥{total:.2}（充值余额 ¥{charge:.2}）"),
                reset_at: None,
            }],
            note: None,
        });
    }

    Ok(AiQuotaInfo {
        supported: false,
        provider_label: config.provider.clone(),
        summary: "该渠道未公开 API 额度查询接口".into(),
        windows: Vec::new(),
        note: Some("当前自动支持 OpenCode Go、DeepSeek、OpenRouter、Moonshot (Kimi)、硅基流动的额度同步；其他订阅请在服务商控制台查看。".into()),
    })
}

#[cfg(test)]
mod error_tests {
    use super::*;

    #[test]
    fn provider_error_redacts_full_and_partial_credentials() {
        let config = AIConfig {
            api_key: "test-secret+value".into(),
            ..AIConfig::default()
        };
        for body in [
            "Incorrect API key provided: test...value. Invalid API key",
            "invalid_api_key: test-secret+value",
            "key=test-secret%2Bvalue",
        ] {
            let error = api_error(reqwest::StatusCode::UNAUTHORIZED, body, &config).to_string();
            assert!(error.contains("401"));
            assert!(error.contains("[已隐藏]"));
            assert!(!error.contains("test-secret"));
            assert!(!error.contains("test...value"));
        }
    }

    #[test]
    fn parses_opencode_go_usage_and_drops_zero_reset_placeholder() {
        let raw = json!({
            "rolling": { "percent": 0, "resetsAt": "2026-12-01T05:00:00Z" },
            "weekly": { "percent": 34.5, "resetsAt": "2026-12-07T00:00:00Z" },
            "monthly": { "used": 20, "limit": 80, "resetsAt": "2027-01-01T00:00:00Z" }
        });
        let info = parse_opencode_go_usage(&raw);
        assert!(info.supported);
        assert_eq!(info.windows.len(), 3);
        assert!(info.windows[0].reset_at.is_none());
        assert_eq!(info.windows[1].used_percent, Some(34.5));
        assert_eq!(info.windows[2].used_percent, Some(25.0));
        assert!(info.summary.contains("周 已用 35%"));
    }

    #[test]
    fn parses_deepseek_and_openrouter_quotas() {
        let ds = parse_deepseek_balance(&json!({
            "is_available": true,
            "balance_infos": [{ "currency": "CNY", "total_balance": "18.50", "granted_balance": "8.50", "topped_up_balance": "10.00" }]
        }));
        assert!(ds.summary.contains("¥18.50"));

        let or = parse_openrouter_key(&json!({
            "data": { "usage": 2.5, "limit": 10.0, "limit_remaining": 7.5 }
        }));
        assert!(or.summary.contains("$2.50 / $10.00"));
        assert_eq!(or.windows[0].used_percent, Some(25.0));
    }
}
