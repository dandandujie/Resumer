"""生成 src/commands/dispatch.rs：按命令名把 JSON 参数分发到各命令函数。
命令清单取自各命令模块里的 `pub fn`（见 COMMANDS），参数名按 camelCase 对应前端字段。
用法：python3 tools/gen_dispatch.py（在 crates/resumer-core 下运行；增删命令后重新生成）。"""
import re, sys, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / "src" / "commands"
COMMANDS = (root / "commands.txt").read_text().split()

def split_params(text):
    out, depth, cur = [], 0, ""
    for ch in text:
        if ch in "<([": depth += 1
        if ch in ">)]": depth -= 1
        if ch == "," and depth == 0:
            out.append(cur); cur = ""
        else:
            cur += ch
    out.append(cur)
    return [p.strip() for p in out if p.strip()]

def camel(name):
    head, *rest = name.strip("_").split("_")
    return head + "".join(part.capitalize() for part in rest)

arms = []
for entry in COMMANDS:
    module, name = entry.split("::")
    source = (root / f"{module}.rs").read_text()
    m = re.search(r"pub (async )?fn %s\s*\((.*?)\)\s*(->\s*([^{]+?))?\s*\{" % re.escape(name), source, re.S)
    if not m:
        sys.exit(f"找不到命令 {entry}")
    args = []
    for param in split_params(m.group(2)):
        pname, ptype = [x.strip() for x in param.split(":", 1)]
        pname = pname.removeprefix("mut ")
        if ptype == "&AppDb": args.append("&host.db")
        elif ptype == "Arc<Host>": args.append("host.clone()")
        elif ptype == "&Host": args.append("&host")
        else: args.append(f'arg(&payload, "{camel(pname)}")?')
    call = f"{module}::{name}({', '.join(args)})" + (".await" if m.group(1) else "")
    if (m.group(4) or "").strip().startswith("Result"):
        arms.append(f'        "{name}" => json({call}.map_err(String::from)?),')
    else:
        arms.append(f'        "{name}" => {{\n            {call};\n            Ok(Value::Null)\n        }}')

(root / "dispatch.rs").write_text('''// 由 tools/gen_dispatch.py 生成，勿手改；命令清单见 commands.txt。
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
%s
        _ => Err(format!("未知命令: {command}")),
    }
}
''' % "\n".join(arms))
