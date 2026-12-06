import type { DatabaseSync } from "node:sqlite";
import { safeRequest, type SafeRequestOptions, type SafeResponse } from "../net.ts";
import {
  deleteCredential,
  getCredentialSummary,
  putCredential,
  revealCredential,
  type SecretLocation,
} from "../secrets.ts";

export type ListenModelKind = "gemini" | "openai";

export type ListenModelConfig = {
  enabled: boolean;
  kind: ListenModelKind;
  baseUrl: string;
  model: string;
};

export type ListenModelSummary = ListenModelConfig & {
  hasKey: boolean;
  keyMask: string | null;
};

const META_KEY = "listen_model_config";
export const listenModelKeyLocation: SecretLocation = {
  ownerKind: "listen-model",
  ownerId: "primary",
  field: "apiKey",
};

const DEFAULT_CONFIG: ListenModelConfig = {
  enabled: false,
  kind: "gemini",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  model: "gemini-2.5-flash",
};

export function getListenModelConfig(db: DatabaseSync): ListenModelSummary {
  const row = db.prepare("SELECT value FROM db_meta WHERE key = ?").get(META_KEY) as
    | { value: string }
    | undefined;
  let parsed: Partial<ListenModelConfig> = {};
  if (row) {
    try {
      parsed = JSON.parse(row.value) as Partial<ListenModelConfig>;
    } catch {
      parsed = {};
    }
  }
  const kind: ListenModelKind = parsed.kind === "openai" ? "openai" : "gemini";
  const defaultBase =
    kind === "openai"
      ? "https://api.openai.com/v1"
      : "https://generativelanguage.googleapis.com/v1beta";
  const summary = getCredentialSummary(listenModelKeyLocation, db);
  return {
    enabled: Boolean(parsed.enabled),
    kind,
    baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : defaultBase,
    model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : DEFAULT_CONFIG.model,
    hasKey: Boolean(summary),
    keyMask: summary?.mask ?? null,
  };
}

export function saveListenModelConfig(
  db: DatabaseSync,
  patch: {
    enabled?: boolean;
    kind?: ListenModelKind;
    baseUrl?: string;
    model?: string;
    apiKey?: string | null;
  },
): ListenModelSummary {
  const current = getListenModelConfig(db);
  const kind: ListenModelKind = patch.kind === "openai" || patch.kind === "gemini" ? patch.kind : current.kind;
  const next: ListenModelConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    kind,
    baseUrl:
      typeof patch.baseUrl === "string" && patch.baseUrl.trim()
        ? patch.baseUrl.trim().slice(0, 300)
        : current.baseUrl,
    model:
      typeof patch.model === "string" && patch.model.trim()
        ? patch.model.trim().slice(0, 120)
        : current.model,
  };
  db.prepare(
    "INSERT INTO db_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(META_KEY, JSON.stringify(next));

  if (patch.apiKey === null) {
    deleteCredential(listenModelKeyLocation, db);
  } else if (typeof patch.apiKey === "string" && patch.apiKey.trim()) {
    putCredential(listenModelKeyLocation, patch.apiKey.trim(), db);
  }
  return getListenModelConfig(db);
}

export type ModelRequestFn = (
  url: string,
  options: SafeRequestOptions,
) => Promise<SafeResponse>;

export async function callListenModel(
  db: DatabaseSync,
  input: {
    prompt: string;
    audio?: { mediaType: string; base64: string };
    maxTokens?: number;
    signal?: AbortSignal;
    request?: ModelRequestFn;
  },
): Promise<{ text: string; model: string } | null> {
  const cfg = getListenModelConfig(db);
  if (!cfg.enabled || !cfg.model) return null;
  const apiKey = revealCredential(listenModelKeyLocation, db);
  if (!apiKey) return null;

  const req = input.request ?? safeRequest;
  const base = cfg.baseUrl.replace(/\/+$/, "");

  if (cfg.kind === "gemini") {
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const parts: unknown[] = [];
    if (input.audio) {
      parts.push({
        inline_data: {
          mime_type: input.audio.mediaType,
          data: input.audio.base64,
        },
      });
    }
    parts.push({ text: input.prompt });

    const res = await req(url, {
      method: "POST",
      credentialed: true,
      allowCustomHost: true,
      timeoutMs: 60_000,
      signal: input.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { maxOutputTokens: input.maxTokens ?? 900 },
      }),
    });
    if (res.status !== 200) throw new Error(`Gemini status ${res.status}`);
    const parsed = JSON.parse(res.text) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text =
      parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    return text.trim() ? { text, model: cfg.model } : null;
  }

  const url = `${base}/chat/completions`;
  const content: unknown = input.audio
    ? [
        { type: "text", text: input.prompt },
        {
          type: "input_audio",
          input_audio: {
            data: input.audio.base64,
            format: input.audio.mediaType === "audio/mp4" ? "m4a" : "mp3",
          },
        },
      ]
    : input.prompt;

  const res = await req(url, {
    method: "POST",
    credentialed: true,
    allowCustomHost: true,
    timeoutMs: 60_000,
    signal: input.signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: input.maxTokens ?? 900,
      messages: [{ role: "user", content }],
    }),
  });
  if (res.status !== 200) throw new Error(`OpenAI-compatible status ${res.status}`);
  const parsed = JSON.parse(res.text) as {
    choices?: { message?: { content?: string | { text?: string }[] } }[];
  };
  const msg = parsed.choices?.[0]?.message?.content;
  const text =
    typeof msg === "string"
      ? msg
      : Array.isArray(msg)
        ? msg.map((part) => part?.text || "").join("")
        : "";
  return text.trim() ? { text, model: cfg.model } : null;
}
