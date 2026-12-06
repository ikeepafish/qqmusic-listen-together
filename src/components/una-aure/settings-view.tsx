import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { BackGlyph } from "../ui/back-glyph.tsx";
import { DELETE_INK } from "../ui/colors.ts";
import { PillPick } from "../ui/pill-pick.tsx";
import { Sheet } from "../ui/sheet.tsx";
import { getJson, postJson } from "../../lib/client/api.ts";
import { nowMs } from "../../lib/time.ts";
import { refreshHome, refreshLive, toast } from "./engine.ts";
import { UA, UA_GLASS, UA_NUMS, UA_PILL, UA_SHEET_GROUND, UA_SHEET_TONE } from "./look.ts";
import { Mid } from "./mid-text.tsx";
import { Ink, NightKey, RIGHT_KEYS_NUDGE, TOP_KEYS_TOP } from "./top-keys.tsx";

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

type ActiveSheet =
  | null
  | { kind: "rotate" }
  | { kind: "model" }
  | { kind: "name"; who: "user" | "ai" }
  | { kind: "password" };

const UA_SHEET = { tone: UA_SHEET_TONE, ground: UA_SHEET_GROUND, font: "var(--font-song)" } as const;

const GROUP_LABEL: CSSProperties = {
  margin: "26px 0 2px",
  fontSize: 11,
  letterSpacing: ".2em",
  color: UA.tag,
  paddingLeft: 1,
};

const ROW_BTN: CSSProperties = {
  width: "100%",
  height: 54,
  border: 0,
  background: "none",
  padding: 0,
  display: "flex",
  alignItems: "center",
  gap: 16,
  color: UA.ink,
  cursor: "pointer",
  textAlign: "left",
  fontFamily: "inherit",
};

const WENKAI_NOTE: CSSProperties = {
  margin: "-6px 0 0 34px",
  fontFamily: "var(--font-wenkai)",
  fontSize: 11,
  lineHeight: 1.6,
  color: UA.soft,
};

const COPY_BTN: CSSProperties = {
  flex: "none",
  alignSelf: "center",
  height: 30,
  padding: "0 14px",
  borderRadius: 999,
  border: 0,
  ...UA_GLASS,
  fontFamily: "inherit",
  fontSize: 12.5,
  color: UA.ink,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const SHEET_INPUT: CSSProperties = {
  height: 44,
  borderRadius: 22,
  border: 0,
  boxSizing: "border-box",
  padding: "0 18px",
  ...UA_GLASS,
  fontFamily: "var(--font-song)",
  fontSize: 16,
  color: UA.ink,
  caretColor: UA.ink,
  outline: "none",
  width: "100%",
};

/**
 * Row icons share one 18px box (24 grid, 1.5 line) and are drawn to the same 16-unit ink box,
 * centred in the grid. They sit on the ink centre of the 15px row text, not on its line box:
 * the Noto Serif SC ink sits 0.7px above the line box centre (measured on WebKit screenshots; with a
 * fixed line-height this offset does not depend on the line-height).
 * `nudge` takes the row's `ROW_INK` (below).
 */
const ROW_TEXT_MID = -0.7;

/**
 * Each label's CJK ink sits a little differently (which strokes reach highest and lowest), so one offset cannot put
 * every row within 0.5: measured per row on WebKit 390 × 844 screenshots (iPhone Safari is the reference),
 * `icon` moves the icon's main body (a speech bubble by its body) onto the label's ink centre, `chevron` the ›.
 * Two-line rows match the first line.
 */
const ROW_INK = {
  login: { icon: -0.45, chevron: -1.2 },
  address: { icon: 0 },
  bearer: { icon: -0.45 },
  rotate: { icon: -0.15, chevron: -0.15 },
  model: { icon: -0.15, chevron: -0.15 },
  userName: { icon: -0.2, chevron: -0.2 },
  aiName: { icon: 1.05, chevron: -0.2 },
  password: { icon: -1.15, chevron: -1.15 },
  logout: { icon: -1.15 },
} as const;

function RowIcon({
  children,
  top = 0,
  nudge = 0,
}: {
  children: ReactNode;
  top?: number;
  nudge?: number;
}) {
  return (
    <svg
      style={{ flex: "none", marginTop: top, transform: `translateY(${ROW_TEXT_MID + nudge}px)` }}
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/**
 * Two-line rows (address / bearer) are top-aligned: the icon is centred on the 22px first line,
 * and RowIcon's `ROW_TEXT_MID` lifts it onto the ink centre as in the one-line rows.
 */
const TWO_LINE_ICON_TOP = (22 - 18) / 2;

function RowChevron({ nudge = 0 }: { nudge?: number }) {
  return (
    <svg
      style={{ flex: "none", transform: `translateY(${ROW_TEXT_MID + nudge}px)` }}
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke={UA.tag}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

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
  onImportFile,
  onLogout,
}: {
  onBack: () => void;
  onOpenDebug?: () => void;
  onImportFile: (file: File) => Promise<void>;
  onLogout: () => void;
}) {
  const [data, setData] = useState<SettingsSnapshot | null>(null);
  const [sheet, setSheet] = useState<ActiveSheet>(null);
  const [saving, setSaving] = useState(false);

  // Freshly rotated secrets held in memory for one-click copy
  const [freshPath, setFreshPath] = useState<string | null>(null);
  const [freshBearer, setFreshBearer] = useState<string | null>(null);

  // Sheet form states
  const [draftName, setDraftName] = useState("");
  const [draftPublicUrl, setDraftPublicUrl] = useState("");
  const [draftAutoEar, setDraftAutoEar] = useState(true);
  const [lmEnabled, setLmEnabled] = useState(false);
  const [lmKind, setLmKind] = useState<ListenModelKind>("gemini");
  const [lmBaseUrl, setLmBaseUrl] = useState("");
  const [lmModel, setLmModel] = useState("");
  const [lmApiKey, setLmApiKey] = useState("");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [sheetError, setSheetError] = useState("");

  const applySnapshot = useCallback((s: SettingsSnapshot) => {
    setData(s);
    setDraftPublicUrl(s.publicUrl);
    setDraftAutoEar(s.autoEar);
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

  const originText = (
    data?.publicUrl?.trim() ||
    (typeof window !== "undefined" && !/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(window.location.origin)
      ? window.location.origin
      : "https://[你的域名]")
  ).replace(/\/+$/, "");

  const pathDisplay = `${originText}/mcp/${freshPath ?? (data?.mcpKeys.pathMask || "••••••••")}`;
  const bearerDisplay = `Bearer ${freshBearer ?? (data?.mcpKeys.bearerMask || "••••••••")}`;

  const qqValid = Boolean(data && data.qqExpires > nowMs());
  const qqStatusText = !data ? "" : qqValid ? (data.qqAutoRenew ? "有效 · 自动续期" : "有效") : "未导入";
  const modelStatusText = !data
    ? ""
    : data.listenModel.enabled && data.listenModel.model
      ? data.listenModel.model
      : "未配置";

  async function handleCopy(kind: "path" | "bearer") {
    if (kind === "path") {
      if (!freshPath) {
        toast("请先点「换一把新钥匙」生成后再复制");
        return;
      }
      const ok = await copyText(`${originText}/mcp/${freshPath}`);
      toast(ok ? "已复制连接地址" : "复制失败");
      return;
    }
    if (!freshBearer) {
      toast("请先点「换一把新钥匙」生成后再复制");
      return;
    }
    const ok = await copyText(`Bearer ${freshBearer}`);
    toast(ok ? "已复制请求头钥匙" : "复制失败");
  }

  async function rotateKey(kind: "path" | "bearer") {
    setSaving(true);
    const r = await postJson<{ ok: boolean; secret: string; settings: SettingsSnapshot }>("/api/settings", {
      action: "rotate-mcp-key",
      kind,
    });
    setSaving(false);
    if (r.ok && r.data) {
      applySnapshot(r.data.settings);
      if (kind === "path") setFreshPath(r.data.secret);
      else setFreshBearer(r.data.secret);
      toast(kind === "path" ? "已换新连接地址，点复制即可" : "已换新请求头钥匙，点复制即可");
    } else {
      toast(r.error?.message || "更换失败");
    }
  }

  async function savePublicUrl() {
    setSaving(true);
    const r = await postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
      action: "profile",
      publicUrl: draftPublicUrl,
    });
    setSaving(false);
    if (r.ok && r.data?.settings) {
      applySnapshot(r.data.settings);
      toast("已保存域名");
    }
  }

  async function saveName(who: "user" | "ai") {
    const clean = draftName.trim();
    if (!clean) return;
    setSaving(true);
    const r = await postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
      action: "profile",
      ...(who === "user" ? { userName: clean } : { aiName: clean }),
    });
    setSaving(false);
    if (r.ok && r.data?.settings) {
      applySnapshot(r.data.settings);
      void refreshLive();
      void refreshHome();
      setSheet(null);
      toast("已保存");
    }
  }

  async function saveModel(clearKey = false) {
    setSaving(true);
    const [r1, r2] = await Promise.all([
      postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
        action: "listen-model",
        enabled: lmEnabled,
        kind: lmKind,
        baseUrl: lmBaseUrl,
        model: lmModel,
        ...(clearKey ? { clearKey: true } : lmApiKey.trim() ? { apiKey: lmApiKey.trim() } : {}),
      }),
      postJson<{ ok: boolean; settings: SettingsSnapshot }>("/api/settings", {
        action: "profile",
        autoEar: draftAutoEar,
      }),
    ]);
    setSaving(false);
    const snap = r2.data?.settings ?? r1.data?.settings;
    if (r1.ok && snap) {
      setLmApiKey("");
      applySnapshot(snap);
      setSheet(null);
      toast(clearKey ? "已清除密钥" : "已保存听歌模型");
    } else {
      setSheetError(r1.error?.message || "保存未完成");
    }
  }

  async function savePassword() {
    setSheetError("");
    if (newPass.length < 8) {
      setSheetError("新密码至少 8 位");
      return;
    }
    if (newPass !== confirmPass) {
      setSheetError("两次输入的新密码不一致");
      return;
    }
    setSaving(true);
    const r = await postJson("/api/auth/password", { currentPassword: curPass, newPassword: newPass });
    setSaving(false);
    if (r.ok) {
      setCurPass("");
      setNewPass("");
      setConfirmPass("");
      setSheet(null);
      toast("密码已修改");
    } else {
      setSheetError(r.error?.message || "当前密码不正确");
    }
  }

  async function handleLogout() {
    await postJson("/api/auth/logout", {});
    onLogout();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", ...UA_NUMS }}>
      {/* Single-row top bar matching the design draft: ← | Settings (Alex Brush 40px) | NightKey */}
      <div
        data-cp-group="off"
        style={{
          flex: "none",
          height: 52,
          padding: `${TOP_KEYS_TOP} 16px 4px`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <button
          type="button"
          aria-label="返回"
          onClick={onBack}
          className="ua-top-btn"
          style={{ justifyContent: "flex-start", paddingLeft: 10, color: UA.ink }}
        >
          <Ink k="back">
            <BackGlyph level="second" />
          </Ink>
        </button>
        <h1
          style={{
            margin: 0,
            fontFamily: '"Alex Brush", cursive',
            fontWeight: 400,
            fontSize: 40,
            lineHeight: "33px",
            fontSynthesis: "none",
            color: UA.ink,
          }}
        >
          Settings
        </h1>
        <div style={{ marginRight: -RIGHT_KEYS_NUDGE }}>
          <NightKey />
        </div>
      </div>

      {/* Borderless list sections matching the design draft */}
      <div className="ua-scroll" style={{ padding: "16px 26px calc(28px + env(safe-area-inset-bottom))" }}>
        {/* Section 1: QQ Music */}
        <p style={{ ...GROUP_LABEL, marginTop: 0 }}>QQ 音乐</p>
        <label style={ROW_BTN}>
          <RowIcon nudge={ROW_INK.login.icon}>
            <circle cx="7" cy="17" r="3" />
            <path d="M10 17V4l10-2v13" />
            <circle cx="17" cy="15" r="3" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>登录态</span>
          {qqStatusText && <span style={{ fontSize: 12.5, color: UA.soft }}><Mid>{qqStatusText}</Mid></span>}
          <RowChevron nudge={ROW_INK.login.chevron} />
          <input
            type="file"
            accept=".json,.txt"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImportFile(f).then(() => load());
              e.target.value = "";
            }}
          />
        </label>

        {/* Section 2: Connect AI */}
        <p style={GROUP_LABEL}>连接 AI</p>
        <div style={{ padding: "12px 0", display: "flex", alignItems: "flex-start", gap: 16 }}>
          <RowIcon top={TWO_LINE_ICON_TOP} nudge={ROW_INK.address.icon}>
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
            <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          </RowIcon>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, lineHeight: "22px" }}>连接地址</div>
            <div
              style={{
                marginTop: 3,
                fontFamily: "var(--font-latin)",
                fontSize: 12.5,
                color: UA.soft,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {pathDisplay}
            </div>
            <div style={{ marginTop: 2, fontSize: 10.5, color: UA.tag }}><Mid>claude.ai、ChatGPT 填这个</Mid></div>
          </div>
          <button type="button" style={COPY_BTN} onClick={() => void handleCopy("path")}>
            复制
          </button>
        </div>

        <div style={{ padding: "12px 0", display: "flex", alignItems: "flex-start", gap: 16 }}>
          <RowIcon top={TWO_LINE_ICON_TOP} nudge={ROW_INK.bearer.icon}>
            <circle cx="8" cy="15" r="4" />
            <path d="M11 12l9-9M17 6l3 3M15 8l2 2" />
          </RowIcon>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, lineHeight: "22px" }}>请求头钥匙</div>
            <div
              style={{
                marginTop: 3,
                fontFamily: "var(--font-latin)",
                fontSize: 12.5,
                color: UA.soft,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {bearerDisplay}
            </div>
            <div style={{ marginTop: 2, fontSize: 10.5, color: UA.tag }}><Mid>Kelivo 这类能填请求头的填这个</Mid></div>
          </div>
          <button type="button" style={COPY_BTN} onClick={() => void handleCopy("bearer")}>
            复制
          </button>
        </div>

        <button type="button" style={ROW_BTN} onClick={() => setSheet({ kind: "rotate" })}>
          <RowIcon nudge={ROW_INK.rotate.icon}>
            <path d="M20 11a8 8 0 0 0-14.9-3M4 13a8 8 0 0 0 14.9 3" />
            <path d="M4 4v4h4M20 20v-4h-4" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>换一把新钥匙</span>
          <RowChevron nudge={ROW_INK.rotate.chevron} />
        </button>
        <p style={WENKAI_NOTE}>换了以后旧的马上失效，记得回各家前端改成新的</p>

        {/* Section 3: Listening */}
        <p style={GROUP_LABEL}>听歌</p>
        <button
          type="button"
          style={ROW_BTN}
          onClick={() => {
            setSheetError("");
            setSheet({ kind: "model" });
          }}
        >
          <RowIcon nudge={ROW_INK.model.icon}>
            <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
            <rect x="4" y="14" width="4" height="6" rx="1.5" />
            <rect x="16" y="14" width="4" height="6" rx="1.5" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>听歌模型</span>
          {modelStatusText && <span style={{ fontSize: 12.5, color: UA.soft }}><Mid>{modelStatusText}</Mid></span>}
          <RowChevron nudge={ROW_INK.model.chevron} />
        </button>
        <p style={WENKAI_NOTE}>选填。不配也能用，只是 AI 听不出感受</p>

        {/* Section 4: Names */}
        <p style={GROUP_LABEL}>称呼</p>
        <button
          type="button"
          style={ROW_BTN}
          onClick={() => {
            setDraftName(data?.userName ?? "我");
            setSheet({ kind: "name", who: "user" });
          }}
        >
          <RowIcon nudge={ROW_INK.userName.icon}>
            <circle cx="12" cy="8" r="4" />
            <path d="M5 20a7 7 0 0 1 14 0" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>你的名字</span>
          <span style={{ fontSize: 12.5, color: UA.soft }}><Mid>{data?.userName ?? "我"}</Mid></span>
          <RowChevron nudge={ROW_INK.userName.chevron} />
        </button>

        <button
          type="button"
          style={ROW_BTN}
          onClick={() => {
            setDraftName(data?.aiName ?? "AI");
            setSheet({ kind: "name", who: "ai" });
          }}
        >
          <RowIcon nudge={ROW_INK.aiName.icon}>
            <path d="M5 5h14v10H9l-4 4z" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}><Mid>AI 的名字</Mid></span>
          <span style={{ fontSize: 12.5, color: UA.soft }}><Mid>{data?.aiName ?? "AI"}</Mid></span>
          <RowChevron nudge={ROW_INK.aiName.chevron} />
        </button>

        {/* Section 5: Password */}
        <p style={GROUP_LABEL}>密码</p>
        <button
          type="button"
          style={ROW_BTN}
          onClick={() => {
            setCurPass("");
            setNewPass("");
            setConfirmPass("");
            setSheetError("");
            setSheet({ kind: "password" });
          }}
        >
          <RowIcon nudge={ROW_INK.password.icon}>
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>修改密码</span>
          <RowChevron nudge={ROW_INK.password.chevron} />
        </button>

        <button type="button" style={ROW_BTN} onClick={() => void handleLogout()}>
          <RowIcon nudge={ROW_INK.logout.icon}>
            <path d="M13 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
            <path d="M9 16l-4-4 4-4M5 12h10" />
          </RowIcon>
          <span style={{ flex: 1, fontSize: 15 }}>退出登录</span>
        </button>
      </div>

      {/* Sheet 1: Rotate MCP Keys & Public Domain */}
      {sheet?.kind === "rotate" && (
        <Sheet latin="Keys" title="换一把新钥匙" onClose={() => setSheet(null)} flush fitContent {...UA_SHEET}>
          <div style={{ padding: "8px 14px 12px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 11, color: UA.soft, paddingLeft: 12 }}>公开域名（选填，用于拼出完整地址）</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="url"
                  placeholder="https://music.example.com"
                  value={draftPublicUrl}
                  onChange={(e) => setDraftPublicUrl(e.target.value)}
                  style={{ ...SHEET_INPUT, flex: 1 }}
                />
                <button type="button" disabled={saving} style={{ ...COPY_BTN, height: 44 }} onClick={() => void savePublicUrl()}>
                  保存
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <button
                type="button"
                disabled={saving}
                style={{ ...COPY_BTN, width: "100%", height: 44, fontSize: 13.5 }}
                onClick={() => void rotateKey("path")}
              >
                换连接地址钥匙（claude.ai / ChatGPT）
              </button>
              <button
                type="button"
                disabled={saving}
                style={{ ...COPY_BTN, width: "100%", height: 44, fontSize: 13.5 }}
                onClick={() => void rotateKey("bearer")}
              >
                换请求头钥匙（Bearer）
              </button>
            </div>
          </div>
        </Sheet>
      )}

      {/* Sheet 2: Listen Model */}
      {sheet?.kind === "model" && (
        <Sheet
          latin="Ear"
          title="听歌模型"
          onClose={() => setSheet(null)}
          onConfirm={() => void saveModel(false)}
          confirmDisabled={saving}
          flush
          fitContent
          {...UA_SHEET}
        >
          <div style={{ padding: "8px 14px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13.5, color: UA.ink }}>
              <span>启用听歌模型</span>
              <input
                type="checkbox"
                checked={lmEnabled}
                onChange={(e) => setLmEnabled(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: "#5d5560" }}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13.5, color: UA.ink }}>
              <span>放歌时自动听歌分析</span>
              <input
                type="checkbox"
                checked={draftAutoEar}
                onChange={(e) => setDraftAutoEar(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: "#5d5560" }}
              />
            </label>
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
            <input
              type="url"
              placeholder={lmKind === "gemini" ? "https://generativelanguage.googleapis.com" : "https://api.openai.com/v1"}
              value={lmBaseUrl}
              onChange={(e) => setLmBaseUrl(e.target.value)}
              style={SHEET_INPUT}
            />
            <input
              type="text"
              placeholder={lmKind === "gemini" ? "gemini-3.5-flash" : "gpt-audio-1.5"}
              value={lmModel}
              onChange={(e) => setLmModel(e.target.value)}
              style={SHEET_INPUT}
            />
            <input
              type="password"
              autoComplete="off"
              placeholder={data?.listenModel.hasKey ? `已保存（${data.listenModel.apiKeyMask}），留空不变` : "API Key"}
              value={lmApiKey}
              onChange={(e) => setLmApiKey(e.target.value)}
              style={SHEET_INPUT}
            />
            {data?.listenModel.hasKey && (
              <div style={{ display: "flex", justifyContent: "flex-start" }}>
                <button
                  type="button"
                  disabled={saving}
                  style={{ ...COPY_BTN, color: DELETE_INK }}
                  onClick={() => void saveModel(true)}
                >
                  清除已存密钥
                </button>
              </div>
            )}
            {sheetError && <div style={{ fontSize: 12, color: DELETE_INK }}>{sheetError}</div>}
          </div>
        </Sheet>
      )}

      {/* Sheet 3: Edit Display Name */}
      {sheet?.kind === "name" && (
        <Sheet
          latin="Name"
          title={sheet.who === "user" ? "你的名字" : "AI 的名字"}
          onClose={() => setSheet(null)}
          onConfirm={() => void saveName(sheet.who)}
          confirmDisabled={saving || !draftName.trim()}
          flush
          fitContent
          {...UA_SHEET}
        >
          <div style={{ padding: "8px 14px 12px" }}>
            <input
              type="text"
              maxLength={24}
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={sheet.who === "user" ? "我" : "AI"}
              style={SHEET_INPUT}
            />
          </div>
        </Sheet>
      )}

      {/* Sheet 4: Change Password */}
      {sheet?.kind === "password" && (
        <Sheet
          latin="Password"
          title="修改密码"
          onClose={() => setSheet(null)}
          onConfirm={() => void savePassword()}
          confirmDisabled={saving || !curPass || !newPass || !confirmPass}
          flush
          fitContent
          {...UA_SHEET}
        >
          <div style={{ padding: "8px 14px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="当前密码"
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              style={SHEET_INPUT}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="新密码（至少 8 位）"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              style={SHEET_INPUT}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="再输一遍新密码"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              style={SHEET_INPUT}
            />
            {sheetError && <div style={{ fontSize: 12, color: DELETE_INK, textAlign: "center" }}>{sheetError}</div>}
          </div>
        </Sheet>
      )}
    </div>
  );
}
