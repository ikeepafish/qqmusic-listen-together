import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { DELETE_INK } from "../ui/colors.ts";
import { PillPick } from "../ui/pill-pick.tsx";
import { DROP_CLASS } from "../ui/water.ts";
import { getJson, postJson } from "../../lib/client/api.ts";
import { formatTicketStamp, nowMs } from "../../lib/time.ts";
import { refreshHome, refreshLive, toast } from "./engine.ts";
import { UA, UA_DROP, UA_GLASS, UA_NUMS, UA_PILL } from "./look.ts";
import { SubTopBar } from "./views-library.tsx";

type ListenModelKind = "gemini" | "openai";

type SettingsSnapshot = {
  userName: string;
  aiName: string;
  publicUrl: string;
  autoEar: boolean;
  qqExpires: number;
  qqAutoRenew: boolean;
  mcpKeys: {
    bearerMask: string;
    bearerUpdatedAt: number;
    pathMask: string;
    pathUpdatedAt: number;
  };
  listenModel: {
    enabled: boolean;
    kind: ListenModelKind;
    baseUrl: string;
    model: string;
    hasKey: boolean;
    apiKeyMask: string;
  };
};

const CARD: CSSProperties = {
  ...UA_GLASS,
  borderRadius: 18,
  padding: "16px 18px",
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

const INPUT_BOX: CSSProperties = {
  height: 38,
  borderRadius: 12,
  background: "rgba(var(--ua-ink-rgb), .05)",
  padding: "0 12px",
  border: "0.5px solid rgba(var(--ua-ink-rgb), .14)",
  fontFamily: "var(--font-song)",
  fontSize: 16,
  zoom: 0.875,
  color: UA.ink,
  caretColor: UA.ink,
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
};

const SECTION_TITLE: CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  color: UA.ink,
  letterSpacing: ".02em",
};

const LABEL: CSSProperties = {
  fontSize: 12,
  color: UA.soft,
  marginBottom: 4,
  display: "block",
};

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function SettingsView({
  onBack,
  onHome,
  onOpenDebug,
  onImportFile,
  onLogout,
}: {
  onBack: () => void;
  onHome: () => void;
  onOpenDebug: () => void;
  onImportFile: (file: File) => Promise<void>;
  onLogout: () => void;
}) {
  const [data, setData] = useState<SettingsSnapshot | null>(null);
  const [userName, setUserName] = useState("我");
  const [aiName, setAiName] = useState("AI");
  const [publicUrl, setPublicUrl] = useState("");
  const [autoEar, setAutoEar] = useState(false);

  const [lmEnabled, setLmEnabled] = useState(false);
  const [lmKind, setLmKind] = useState<ListenModelKind>("gemini");
  const [lmBaseUrl, setLmBaseUrl] = useState("");
  const [lmModel, setLmModel] = useState("");
  const [lmApiKey, setLmApiKey] = useState("");
  const [showLmKey, setShowLmKey] = useState(false);

  const [freshBearer, setFreshBearer] = useState<string | null>(null);
  const [freshPath, setFreshPath] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState("");

  const applySnapshot = useCallback((s: SettingsSnapshot) => {
    setData(s);
    setUserName(s.userName);
    setAiName(s.aiName);
    setPublicUrl(s.publicUrl);
    setAutoEar(s.autoEar);
    setLmEnabled(s.listenModel.enabled);
    setLmKind(s.listenModel.kind);
    setLmBaseUrl(s.listenModel.baseUrl);
    setLmModel(s.listenModel.model);
  }, []);

  const load = useCallback(async () => {
    const r = await getJson<SettingsSnapshot>("/api/settings");
    if (r.ok && r.data) applySnapshot(r.data);
  }, [applySnapshot]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const baseOrigin = (publicUrl.trim() || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/+$/, "");

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving("profile");
    const r = await postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
      action: "profile",
      userName,
      aiName,
      publicUrl,
      autoEar,
    });
    setSaving("");
    if (r.ok && r.data?.settings) {
      applySnapshot(r.data.settings);
      void refreshLive();
      void refreshHome();
      toast("已保存基本设置");
    } else {
      toast(r.error?.message || "保存未完成");
    }
  }

  async function saveListenModel(e: FormEvent, clearKey = false) {
    e.preventDefault();
    setSaving("lm");
    const r = await postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
      action: "listen-model",
      enabled: lmEnabled,
      kind: lmKind,
      baseUrl: lmBaseUrl,
      model: lmModel,
      ...(clearKey ? { clearKey: true } : lmApiKey.trim() ? { apiKey: lmApiKey.trim() } : {}),
    });
    setSaving("");
    if (r.ok && r.data?.settings) {
      setLmApiKey("");
      applySnapshot(r.data.settings);
      toast(clearKey ? "已清除模型密钥" : "已保存听歌模型");
    } else {
      toast(r.error?.message || "保存未完成");
    }
  }

  async function handleRotateKey(kind: "bearer" | "path") {
    setSaving(`key-${kind}`);
    const r = await postJson<{ ok: boolean; secret: string; settings: SettingsSnapshot }>("/api/settings", {
      action: "rotate-mcp-key",
      kind,
    });
    setSaving("");
    if (r.ok && r.data) {
      applySnapshot(r.data.settings);
      if (kind === "bearer") setFreshBearer(r.data.secret);
      else setFreshPath(r.data.secret);
      toast("已换新密钥，旧密钥已立即失效");
    } else {
      toast(r.error?.message || "更换密钥失败");
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 6) return;
    setSaving("password");
    const r = await postJson("/api/auth/password", { currentPassword, newPassword });
    setSaving("");
    if (r.ok) {
      setCurrentPassword("");
      setNewPassword("");
      toast("密码已更新");
    } else {
      toast(r.error?.message || "密码更新失败");
    }
  }

  async function handleLogout() {
    await postJson("/api/auth/logout", {});
    onLogout();
  }

  const qqValid = Boolean(data && data.qqExpires > nowMs());

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <SubTopBar title="Settings" sub="设置" onBack={onBack} onHome={onHome} />

      <div
        className="ua-scroll"
        style={{
          padding: "4px 22px calc(116px + env(safe-area-inset-bottom))",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          ...UA_NUMS,
        }}
      >
        {/* 1. QQ Music Login Status */}
        <section style={CARD}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={SECTION_TITLE}>QQ 音乐登录态</span>
            <span style={{ fontSize: 12, color: qqValid ? UA.ink : DELETE_INK }}>
              {qqValid && data ? `有效 · 至 ${formatTicketStamp(data.qqExpires)}` : "未导入或已过期"}
            </span>
          </div>
          <div style={{ fontSize: 11.5, lineHeight: 1.6, color: UA.soft }}>
            {data?.qqAutoRenew
              ? "已包含自动续期凭据，服务会在到期前自动续期。"
              : "从浏览器登录 y.qq.com 后导出 Cookie JSON 导入；若包含刷新凭据会自动续期。"}
          </div>
          <div>
            <label className="ua-water" style={{ cursor: "pointer" }}>
              导入 Cookie JSON
              <input
                type="file"
                accept=".json,.txt"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    void onImportFile(f).then(() => load());
                  }
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </section>

        {/* 2. Display Names & Public URL */}
        <form onSubmit={(e) => void saveProfile(e)} style={CARD}>
          <div style={SECTION_TITLE}>显示名与偏好</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label htmlFor="ua-set-username" style={LABEL}>
                我的显示名
              </label>
              <input
                id="ua-set-username"
                type="text"
                maxLength={24}
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                style={INPUT_BOX}
              />
            </div>
            <div>
              <label htmlFor="ua-set-ainame" style={LABEL}>
                AI 的显示名
              </label>
              <input
                id="ua-set-ainame"
                type="text"
                maxLength={24}
                value={aiName}
                onChange={(e) => setAiName(e.target.value)}
                style={INPUT_BOX}
              />
            </div>
          </div>

          <div>
            <label htmlFor="ua-set-publicurl" style={LABEL}>
              公开访问地址（https 反代域名，用于拼出连接地址）
            </label>
            <input
              id="ua-set-publicurl"
              type="url"
              placeholder="https://music.example.com"
              value={publicUrl}
              onChange={(e) => setPublicUrl(e.target.value)}
              style={INPUT_BOX}
            />
          </div>

          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer" }}>
            <span style={{ fontSize: 12.5, color: UA.ink }}>放歌时自动生成听歌特征与听感</span>
            <input
              type="checkbox"
              checked={autoEar}
              onChange={(e) => setAutoEar(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: "#5d5560" }}
            />
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" disabled={saving === "profile"} className="ua-water">
              {saving === "profile" ? "…" : "保存偏好"}
            </button>
          </div>
        </form>

        {/* 3. MCP Keys */}
        <section style={CARD}>
          <div style={SECTION_TITLE}>MCP 接入密钥</div>
          <div style={{ fontSize: 11.5, lineHeight: 1.6, color: UA.soft }}>
            明文只在生成或更换那一次显示。换完后旧密钥立即断开失效，记得同步更新客户端里的地址或请求头。
          </div>

          {/* URL Path Secret */}
          <div style={{ paddingTop: 4, borderTop: `0.5px solid ${UA.track}`, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: UA.ink }}>地址密钥（claude.ai / ChatGPT 免头接入）</div>
                <div style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", color: UA.soft }}>
                  {data?.mcpKeys.pathMask || "…"}
                </div>
              </div>
              <button
                type="button"
                className="ua-water"
                disabled={saving === "key-path"}
                onClick={() => void handleRotateKey("path")}
              >
                {saving === "key-path" ? "…" : "换一把"}
              </button>
            </div>
            {freshPath && (
              <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(var(--ua-ink-rgb), .06)", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: 11, color: UA.soft }}>新 Streamable HTTP 地址（仅显示这一次）：</div>
                <div style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", wordBreak: "break-all", color: UA.ink }}>
                  {`${baseOrigin}/mcp/${freshPath}`}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                  <button
                    type="button"
                    className="ua-water"
                    onClick={() => void copyText(`${baseOrigin}/mcp/${freshPath}`).then((ok) => toast(ok ? "已复制 /mcp 地址" : "复制失败"))}
                  >
                    复制 /mcp 地址
                  </button>
                  <button
                    type="button"
                    className="ua-water"
                    onClick={() => void copyText(`${baseOrigin}/sse/${freshPath}`).then((ok) => toast(ok ? "已复制 /sse 地址" : "复制失败"))}
                  >
                    复制 /sse 地址
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bearer Token */}
          <div style={{ paddingTop: 8, borderTop: `0.5px solid ${UA.track}`, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: UA.ink }}>请求头密钥（Authorization: Bearer）</div>
                <div style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", color: UA.soft, wordBreak: "break-all" }}>
                  {data?.mcpKeys.bearerMask || "…"} · 端点 {`${baseOrigin}/mcp`}
                </div>
              </div>
              <button
                type="button"
                className="ua-water"
                disabled={saving === "key-bearer"}
                onClick={() => void handleRotateKey("bearer")}
              >
                {saving === "key-bearer" ? "…" : "换一把"}
              </button>
            </div>
            {freshBearer && (
              <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(var(--ua-ink-rgb), .06)", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: 11, color: UA.soft }}>新 Bearer 密钥（仅显示这一次）：</div>
                <div style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", wordBreak: "break-all", color: UA.ink }}>
                  {freshBearer}
                </div>
                <div>
                  <button
                    type="button"
                    className="ua-water"
                    onClick={() => void copyText(freshBearer).then((ok) => toast(ok ? "已复制 Bearer 密钥" : "复制失败"))}
                  >
                    复制密钥
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 4. Optional Listen Model */}
        <form onSubmit={(e) => void saveListenModel(e, false)} style={CARD}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={SECTION_TITLE}>听歌模型（选填）</span>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: UA.soft, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={lmEnabled}
                onChange={(e) => setLmEnabled(e.target.checked)}
                style={{ width: 15, height: 15, accentColor: "#5d5560" }}
              />
              启用
            </label>
          </div>
          <div style={{ fontSize: 11.5, lineHeight: 1.6, color: UA.soft }}>
            不填也能用信号特征（BPM、调性、能量曲线）；填上支持音频输入的多模态模型后，`listen` 还会写出分段听感。
          </div>

          <PillPick
            label="接口协议"
            options={[
              { value: "gemini", label: "Gemini" },
              { value: "openai", label: "OpenAI 兼容" },
            ]}
            value={lmKind}
            onPick={setLmKind}
            font="12.5px/1 var(--font-song)"
            skin={UA_PILL}
          />

          <div>
            <label htmlFor="ua-lm-baseurl" style={LABEL}>
              接口地址
            </label>
            <input
              id="ua-lm-baseurl"
              type="url"
              placeholder={lmKind === "gemini" ? "https://generativelanguage.googleapis.com" : "https://api.openai.com/v1"}
              value={lmBaseUrl}
              onChange={(e) => setLmBaseUrl(e.target.value)}
              style={INPUT_BOX}
            />
          </div>

          <div>
            <label htmlFor="ua-lm-model" style={LABEL}>
              模型名
            </label>
            <input
              id="ua-lm-model"
              type="text"
              placeholder={lmKind === "gemini" ? "gemini-2.5-flash" : "gpt-4o-audio-preview"}
              value={lmModel}
              onChange={(e) => setLmModel(e.target.value)}
              style={INPUT_BOX}
            />
          </div>

          <div>
            <label htmlFor="ua-lm-key" style={LABEL}>
              API Key {data?.listenModel.hasKey ? `（已保存：${data.listenModel.apiKeyMask}）` : "（未设置）"}
            </label>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                id="ua-lm-key"
                type={showLmKey ? "text" : "password"}
                autoComplete="off"
                placeholder={data?.listenModel.hasKey ? "留空则保留现有密钥" : "填入 API Key"}
                value={lmApiKey}
                onChange={(e) => setLmApiKey(e.target.value)}
                style={INPUT_BOX}
              />
              <button
                type="button"
                aria-label={showLmKey ? "隐藏 API Key" : "显示 API Key"}
                onClick={() => setShowLmKey((v) => !v)}
                className="ua-water"
                style={{ flex: "none" }}
              >
                {showLmKey ? "隐藏" : "显示"}
              </button>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            {data?.listenModel.hasKey ? (
              <button
                type="button"
                className="ua-water"
                style={{ color: DELETE_INK }}
                onClick={(e) => void saveListenModel(e, true)}
              >
                清除密钥
              </button>
            ) : (
              <span />
            )}
            <button type="submit" disabled={saving === "lm"} className="ua-water">
              {saving === "lm" ? "…" : "保存模型"}
            </button>
          </div>
        </form>

        {/* 5. Password Change & Diagnostics */}
        <form onSubmit={(e) => void handleChangePassword(e)} style={CARD}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={SECTION_TITLE}>修改访问密码</span>
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              style={{ border: 0, background: "none", fontSize: 12, color: UA.soft, cursor: "pointer", fontFamily: "var(--font-song)" }}
            >
              {showPass ? "隐藏密码" : "显示密码"}
            </button>
          </div>

          <div>
            <label htmlFor="ua-cur-password" style={LABEL}>
              当前密码
            </label>
            <input
              id="ua-cur-password"
              name="currentPassword"
              type={showPass ? "text" : "password"}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              style={INPUT_BOX}
            />
          </div>

          <div>
            <label htmlFor="ua-new-password" style={LABEL}>
              新密码（至少 6 位）
            </label>
            <input
              id="ua-new-password"
              name="newPassword"
              type={showPass ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={6}
              maxLength={200}
              enterKeyHint="done"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              style={INPUT_BOX}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="submit"
              disabled={saving === "password" || !currentPassword || newPassword.length < 6}
              className="ua-water"
            >
              {saving === "password" ? "…" : "更新密码"}
            </button>
          </div>
        </form>

        {/* 6. Trace & Logout */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 2px" }}>
          <button type="button" className="ua-water" onClick={onOpenDebug}>
            播放排查记录
          </button>
          <button
            type="button"
            className={`ua-tap ${DROP_CLASS}`}
            onClick={() => void handleLogout()}
            style={{
              ...UA_DROP,
              height: 32,
              padding: "0 16px",
              borderRadius: 999,
              fontFamily: "var(--font-song)",
              fontSize: 12.5,
              color: DELETE_INK,
              cursor: "pointer",
            }}
          >
            <span>退出登录</span>
          </button>
        </div>
      </div>
    </div>
  );
}
