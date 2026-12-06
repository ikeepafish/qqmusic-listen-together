import { useState, type CSSProperties, type FormEvent } from "react";
import { DELETE_INK } from "../ui/colors.ts";
import { postJson } from "../../lib/client/api.ts";
import { CoverBackdrop } from "./cover-backdrop.tsx";
import { DEFAULT_PALETTE } from "./cover-color.ts";
import { UA, UA_GLASS, uaVars } from "./look.ts";
import { useUaNight } from "./night.ts";
import { NightKey, RIGHT_KEYS_NUDGE, TOP_KEYS_TOP } from "./top-keys.tsx";

const FIELD_STYLE: CSSProperties = {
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

export function AuthView({
  initialized,
  onAuthenticated,
}: {
  initialized: boolean;
  onAuthenticated: () => void;
}) {
  const night = useUaNight();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const rootStyle = uaVars(night, "purple");
  const isSetup = !initialized;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    if (isSetup) {
      if (password.length < 8) {
        setError("密码至少 8 位");
        return;
      }
      if (confirm !== password) {
        setError("两次输入的密码不一致");
        return;
      }
    }
    setError("");
    setBusy(true);
    const endpoint = isSetup ? "/api/auth/setup" : "/api/auth/login";
    const res = await postJson<{ ok?: boolean }>(
      endpoint,
      isSetup ? { password, setupCode } : { password },
    );
    setBusy(false);
    if (res.ok) {
      setPassword("");
      setConfirm("");
      setSetupCode("");
      onAuthenticated();
      return;
    }
    setError(res.error?.message || (isSetup ? "密码设置未完成" : "密码不正确"));
  }

  return (
    <div
      className="ua-root"
      data-ua-night={night ? "" : undefined}
      style={{
        ...(rootStyle as CSSProperties),
        alignItems: "center",
        padding: "calc(min(186px, 22vh) + env(safe-area-inset-top)) 40px 0",
        boxSizing: "border-box",
      }}
    >
      <CoverBackdrop
        ground={night ? DEFAULT_PALETTE.night : DEFAULT_PALETTE.day}
        dayImage={null}
        night={night}
        veil="list"
        lotus={true}
      />

      <div
        data-cp-group="off"
        style={{ position: "fixed", right: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}
      >
        <NightKey />
      </div>

      <h1
        style={{
          margin: 0,
          fontFamily: '"Alex Brush", cursive',
          fontWeight: 400,
          fontSize: 55,
          lineHeight: "45px",
          fontSynthesis: "none",
          color: UA.ink,
        }}
      >
        Audimus
      </h1>

      <p
        style={{
          margin: "18px 0 0",
          fontSize: 12.5,
          lineHeight: 1.9,
          color: UA.soft,
          textAlign: "center",
        }}
      >
        {isSetup ? "第一次打开，先设一个密码" : "输入密码继续"}
      </p>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        style={{
          marginTop: 46,
          width: "100%",
          maxWidth: 310,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {isSetup && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11, color: UA.soft, paddingLeft: 16 }}>设置码（服务器日志里）</span>
            <input
              id="audimus-setup-code"
              name="setupCode"
              type="text"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              maxLength={64}
              enterKeyHint="next"
              value={setupCode}
              onChange={(e) => setSetupCode(e.target.value)}
              style={FIELD_STYLE}
            />
          </label>
        )}

        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 11, color: UA.soft, paddingLeft: 16 }}>密码</span>
          <input
            id={isSetup ? "audimus-setup-password" : "audimus-login-password"}
            name="password"
            type="password"
            autoComplete={isSetup ? "new-password" : "current-password"}
            required
            minLength={isSetup ? 8 : 1}
            maxLength={200}
            enterKeyHint={isSetup ? "next" : "done"}
            placeholder={isSetup ? "至少 8 位" : ""}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={FIELD_STYLE}
          />
        </label>

        {isSetup && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11, color: UA.soft, paddingLeft: 16 }}>再输一遍</span>
            <input
              id="audimus-setup-confirm"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={200}
              enterKeyHint="done"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              style={FIELD_STYLE}
            />
          </label>
        )}

        {error && (
          <div role="alert" style={{ marginTop: 4, fontSize: 12, color: DELETE_INK, textAlign: "center" }}>
            {error}
          </div>
        )}

        <div style={{ marginTop: 22, display: "flex", justifyContent: "center" }}>
          <button
            type="submit"
            disabled={busy || !password || (isSetup && (!confirm || !setupCode))}
            className="ua-tap"
            style={{
              height: 44,
              minWidth: 120,
              padding: "0 22px",
              borderRadius: 999,
              border: 0,
              ...UA_GLASS,
              fontFamily: "var(--font-song)",
              fontSize: 13,
              letterSpacing: ".2em",
              color: UA.ink,
              cursor: busy ? "default" : "pointer",
              opacity: busy ? 0.55 : 1,
            }}
          >
            <span>{busy ? "…" : "进入"}</span>
          </button>
        </div>
      </form>

      <p
        style={{
          margin: "auto 0 calc(36px + env(safe-area-inset-bottom))",
          fontFamily: "var(--font-wenkai)",
          fontSize: 11,
          lineHeight: 1.6,
          color: UA.soft,
          textAlign: "center",
        }}
      >
        这台设备会记住你，下次不用再输
      </p>
    </div>
  );
}
