import { useState, type CSSProperties, type FormEvent } from "react";
import { DELETE_INK } from "../ui/colors.ts";
import { titleType } from "../ui/title-type.ts";
import { DROP_CLASS } from "../ui/water.ts";
import { postJson } from "../../lib/client/api.ts";
import { CoverBackdrop } from "./cover-backdrop.tsx";
import { DEFAULT_PALETTE } from "./cover-color.ts";
import { UA, UA_DROP, UA_GLASS, uaVars } from "./look.ts";
import { useUaNight } from "./night.ts";
import { NightKey, RIGHT_KEYS_NUDGE, TOP_KEYS_TOP } from "./top-keys.tsx";

export function AuthView({
  initialized,
  onAuthenticated,
}: {
  initialized: boolean;
  onAuthenticated: () => void;
}) {
  const night = useUaNight();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const rootStyle = uaVars(night, "pink");
  const isSetup = !initialized;
  const inputId = isSetup ? "audimus-setup-password" : "audimus-login-password";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setError("");
    setBusy(true);
    const endpoint = isSetup ? "/api/auth/setup" : "/api/auth/login";
    const res = await postJson<{ ok?: boolean }>(endpoint, { password });
    setBusy(false);
    if (res.ok) {
      setPassword("");
      onAuthenticated();
      return;
    }
    setError(res.error?.message || (isSetup ? "密码设置未完成" : "密码不正确"));
  }

  return (
    <div
      className="ua-root"
      data-ua-night={night ? "" : undefined}
      style={{ ...(rootStyle as CSSProperties), justifyContent: "center", alignItems: "center" }}
    >
      <CoverBackdrop ground={night ? DEFAULT_PALETTE.night : DEFAULT_PALETTE.day} night={night} veil="list" lotus={false} />

      <div
        data-cp-group="off"
        style={{ position: "fixed", right: 16 - RIGHT_KEYS_NUDGE, top: TOP_KEYS_TOP, zIndex: 2 }}
      >
        <NightKey />
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        style={{
          width: "min(338px, calc(100% - 52px))",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "0 4px",
          boxSizing: "border-box",
        }}
      >
        <h1 style={{ margin: 0, ...titleType("sub"), color: UA.ink }}>Audimus</h1>
        <p style={{ margin: "10px 0 28px", fontSize: 12, lineHeight: 1.7, color: UA.soft, textAlign: "center" }}>
          {isSetup ? "第一次打开，设一个访问密码（至少 6 位）" : "输入访问密码进入一起听"}
        </p>

        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 10 }}>
          <label
            htmlFor={inputId}
            style={{ fontSize: 12, color: UA.soft, paddingLeft: 10 }}
          >
            {isSetup ? "设置访问密码" : "访问密码"}
          </label>

          <div
            style={{
              height: 46,
              borderRadius: 23,
              ...UA_GLASS,
              padding: "0 8px 0 18px",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <input
              id={inputId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={isSetup ? "new-password" : "current-password"}
              required
              minLength={isSetup ? 6 : 1}
              maxLength={200}
              enterKeyHint="done"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetup ? "至少 6 位字符" : "输入密码"}
              style={{
                flex: 1,
                minWidth: 0,
                border: 0,
                outline: "none",
                background: "transparent",
                fontFamily: "var(--font-song)",
                fontSize: 16,
                color: UA.ink,
                caretColor: UA.ink,
              }}
            />
            <button
              type="button"
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
              style={{
                height: 32,
                padding: "0 10px",
                border: 0,
                borderRadius: 16,
                background: "transparent",
                fontFamily: "var(--font-song)",
                fontSize: 12,
                color: UA.soft,
                cursor: "pointer",
                flex: "none",
              }}
            >
              {showPassword ? "隐藏" : "显示"}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" style={{ marginTop: 12, fontSize: 12, color: DELETE_INK, textAlign: "center" }}>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || (isSetup ? password.length < 6 : password.length < 1)}
          className={`ua-tap ${DROP_CLASS}`}
          style={{
            ...UA_DROP,
            marginTop: 22,
            width: "100%",
            height: 44,
            borderRadius: 22,
            fontFamily: "var(--font-song)",
            fontSize: 14.5,
            letterSpacing: ".06em",
            color: UA.ink,
            cursor: busy ? "default" : "pointer",
            opacity: busy || (isSetup ? password.length < 6 : password.length < 1) ? 0.5 : 1,
          }}
        >
          <span>{busy ? "…" : isSetup ? "设好密码并进入" : "进入播放器"}</span>
        </button>
      </form>
    </div>
  );
}
