import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import test from "node:test";
import { serve } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getDb } from "../lib/db.ts";
import { _revealMcpKeysForTest } from "../lib/secrets.ts";
import { zonedParts } from "../lib/time.ts";
import { _resetQqCacheForTest, _setRpcForTest } from "../lib/una-aure/qq.ts";
import { runDueScheduledShares, stopScheduler } from "../lib/una-aure/scheduler.ts";
import { listPlayerShares } from "../lib/una-aure/store.ts";
import { createApp } from "./app.ts";
import { ensureSetupCode, formatSetupCode } from "./auth.ts";
import { closeMcpSessions, mcpSessionCounts, pruneIdleMcpSessions } from "./mcp.ts";

const EXPECTED_READ_TOOLS = [
  "now_playing",
  "search",
  "browse",
  "get_list",
  "get_queue",
  "get_lyrics",
  "get_notes",
  "check_mailbox",
  "listen_result",
];

const EXPECTED_WRITE_TOOLS = [
  "listen",
  "play",
  "queue_add",
  "play_next",
  "queue_remove",
  "queue_clear",
  "control",
  "leave_note",
  "save_to_echoes",
  "keep",
  "unkeep",
  "share_song",
];

function installFakeQqRpc() {
  const tracks: Record<string, { mid: string; id: number; name: string; singer: { mid: string; name: string }[]; album: { mid: string; name: string }; interval: number; file: { media_mid: string; try_begin: number } }> = {
    "001DEMO01": {
      mid: "001DEMO01",
      id: 1001,
      name: "Moonlit Harbor",
      singer: [{ mid: "009SINGER1", name: "Harbor Ensemble" }],
      album: { mid: "008ALBUM01", name: "Night Tides" },
      interval: 215,
      file: { media_mid: "001DEMO01", try_begin: 62000 },
    },
    "002DEMO02": {
      mid: "002DEMO02",
      id: 1002,
      name: "Lantern Waltz",
      singer: [{ mid: "009SINGER1", name: "Harbor Ensemble" }],
      album: { mid: "008ALBUM01", name: "Night Tides" },
      interval: 198,
      file: { media_mid: "002DEMO02", try_begin: 48000 },
    },
    "003DEMO03": {
      mid: "003DEMO03",
      id: 1003,
      name: "Paper Boat",
      singer: [{ mid: "009SINGER2", name: "Cloud Trio" }],
      album: { mid: "008ALBUM02", name: "Drifting" },
      interval: 184,
      file: { media_mid: "003DEMO03", try_begin: 50000 },
    },
  };

  const lrcBase64 = Buffer.from(
    "[00:05.00]Lanterns on the water\n[00:12.00]Drifting past the pier\n[00:20.00]Softly into midnight",
    "utf8",
  ).toString("base64");
  const transBase64 = Buffer.from(
    "[00:05.00]水面上的灯火\n[00:12.00]慢慢飘过栈桥\n[00:20.00]轻轻落入午夜",
    "utf8",
  ).toString("base64");

  _setRpcForTest(async (_module, method, param) => {
    const p = param as Record<string, unknown>;
    if (method === "get_song_detail_yqq") {
      const mid = String(p.song_mid || "001DEMO01");
      return { track_info: tracks[mid] ?? tracks["001DEMO01"] };
    }
    if (method === "GetPlayLyricInfo") {
      return { lyric: lrcBase64, trans: transBase64 };
    }
    if (method === "DoSearchForQQMusicDesktop") {
      return {
        body: {
          song: { list: Object.values(tracks) },
          singer: { list: [{ singerMID: "009SINGER1", singerName: "Harbor Ensemble" }] },
          album: { list: [{ albumMID: "008ALBUM01", albumName: "Night Tides", singerName: "Harbor Ensemble", publicTime: "2026-01-01" }] },
          songlist: { list: [{ dissname: "Evening Study", dissid: "8001", song_count: 2, imgurl: "" }] },
        },
      };
    }
    if (method === "srf_diss_info.DissInfoServer" || method === "uniform_get_Dissinfo") {
      return {
        songlist: Object.values(tracks).slice(0, 2),
        total_song_num: 2,
        dirinfo: { title: "Evening Study" },
      };
    }
    if (method === "GetAlbumSongList") {
      return {
        songList: Object.values(tracks)
          .slice(0, 2)
          .map((songInfo) => ({ songInfo })),
        totalNum: 2,
      };
    }
    if (method === "GetSingerSongList") {
      return {
        songList: Object.values(tracks)
          .slice(0, 2)
          .map((songInfo) => ({ songInfo })),
        totalNum: 2,
      };
    }
    if (method === "GetSingerDetail") {
      return { singer_list: [{ basic_info: { singer_mid: "009SINGER1", name: "Harbor Ensemble" } }] };
    }
    if (method === "GetAlbumList") {
      return { albumList: [{ albumMID: "008ALBUM01", albumName: "Night Tides", singerName: "Harbor Ensemble", publishDate: "2026-01-01" }], total: 1 };
    }
    if (method === "GetTrackInfo" || method === "get_all_recommend") {
      return { tracks: Object.values(tracks) };
    }
    if (method === "get_recommend_feed") {
      return { v_shelf: [{ v_niche: [{ v_card: [{ id: "8001", sub_title: "Daily" }] }] }] };
    }
    if (method === "GetDetail") {
      return {
        data: { period: "2026_48" },
        songInfoList: Object.values(tracks),
      };
    }
    if (method === "GetFollowSingerList") {
      return { list: [{ mid: "009SINGER1", name: "Harbor Ensemble" }], total: 1 };
    }
    if (method === "GetPlayLyricInfo") {
      return { lyric: lrcBase64, trans: transBase64 };
    }
    return { songlist: [], total_song_num: 0, list: [] };
  });
}

function textOf(res: Awaited<ReturnType<Client["callTool"]>>): string {
  const list = (res as { content?: { type: string; text?: string }[] }).content ?? [];
  return list.map((c) => c.text ?? "").join("\n");
}

test("end-to-end Web Auth, MCP (/mcp & /sse, Bearer & Path Secret), key rotation, log redaction, and all 21 tools", async () => {
  installFakeQqRpc();
  const accessLogs: string[] = [];
  const app = createApp({ onAccessLog: (line) => accessLogs.push(line) });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const openClients: Client[] = [];

  try {
    // 1. Unauthenticated Web API & Audio Stream must return 401
    for (const path of [
      "/api/una-aure",
      "/api/una-aure?op=audio&mid=001DEMO01",
      "/api/settings",
      "/api/debug/una-play",
      "/api/events",
    ]) {
      const r = await fetch(`${baseUrl}${path}`);
      assert.equal(r.status, 401, `expected 401 on ${path}`);
    }

    // 2. First-launch password setup + login + settings redaction check
    const status0 = (await (await fetch(`${baseUrl}/api/auth/status`)).json()) as {
      initialized: boolean;
      authenticated: boolean;
    };
    assert.deepEqual(status0, { initialized: false, authenticated: false });

    const setupCode = ensureSetupCode(getDb())!;
    assert.ok(setupCode && setupCode.length >= 16);
    const postSetup = (body: unknown) =>
      fetch(`${baseUrl}/api/auth/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    // Without the one-time code nobody can claim a fresh deployment
    assert.equal((await postSetup({ password: "attacker-pass-1" })).status, 403);
    assert.equal(
      (await postSetup({ password: "attacker-pass-1", setupCode: "0000-0000-0000-0000" })).status,
      403,
    );
    // Concurrent first setups with the right code: exactly one wins, the other cannot overwrite
    const [firstRes, raceRes] = await Promise.all([
      postSetup({ password: "test-password-123", setupCode: formatSetupCode(setupCode).toUpperCase() }),
      postSetup({ password: "racing-password-9", setupCode }),
    ]);
    assert.deepEqual([firstRes.status, raceRes.status].sort(), [200, 409]);
    assert.equal(ensureSetupCode(getDb()), null, "setup code stops working once a password exists");
    const setupRes = firstRes.status === 200 ? firstRes : raceRes;
    const cookieHeader = setupRes.headers.get("set-cookie") || "";
    assert.match(cookieHeader, /HttpOnly/i);
    const sessionCookie = cookieHeader.split(";")[0]!;

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    assert.equal(badLogin.status, 401);

    const keys0 = _revealMcpKeysForTest();
    const settingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(settingsRes.status, 200);
    const settingsText = await settingsRes.text();
    assert.ok(!settingsText.includes(keys0.bearer), "GET /api/settings must never leak bearer secret");
    assert.ok(!settingsText.includes(keys0.path), "GET /api/settings must never leak path secret");

    // 3. MCP Auth Rejection: missing key & wrong key on /mcp and /sse
    for (const badReq of [
      fetch(`${baseUrl}/mcp`, { method: "POST" }),
      fetch(`${baseUrl}/mcp`, { method: "POST", headers: { Authorization: "Bearer wrong-token" } }),
      fetch(`${baseUrl}/mcp/wrong-path-secret`, { method: "POST" }),
      fetch(`${baseUrl}/sse`),
      fetch(`${baseUrl}/sse/wrong-path-secret`),
    ]) {
      const r = await badReq;
      assert.equal(r.status, 401);
    }

    // 4. Connect all 4 MCP transport + auth combinations
    // 4a. Streamable HTTP + Bearer
    const clientHttpBearer = new Client({ name: "test-http-bearer", version: "1.0.0" });
    openClients.push(clientHttpBearer);
    await clientHttpBearer.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${keys0.bearer}` } },
      }),
    );

    // 4b. Streamable HTTP + URL Path Secret (no Authorization header)
    const clientHttpPath = new Client({ name: "test-http-path", version: "1.0.0" });
    openClients.push(clientHttpPath);
    await clientHttpPath.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp/${keys0.path}`)));

    // 4c. Legacy SSE + Bearer
    const clientSseBearer = new Client({ name: "test-sse-bearer", version: "1.0.0" });
    openClients.push(clientSseBearer);
    await clientSseBearer.connect(
      new SSEClientTransport(new URL(`${baseUrl}/sse`), {
        eventSourceInit: {
          fetch: (url, init) =>
            fetch(url, {
              ...init,
              headers: {
                ...(init?.headers as Record<string, string> | undefined),
                Authorization: `Bearer ${keys0.bearer}`,
              },
            }),
        },
        requestInit: { headers: { Authorization: `Bearer ${keys0.bearer}` } },
      }),
    );

    // 4d. Legacy SSE + URL Path Secret
    const clientSsePath = new Client({ name: "test-sse-path", version: "1.0.0" });
    openClients.push(clientSsePath);
    await clientSsePath.connect(new SSEClientTransport(new URL(`${baseUrl}/sse/${keys0.path}`)));

    // 5. Verify tool catalog & annotations across transports
    for (const cl of [clientHttpBearer, clientHttpPath, clientSseBearer, clientSsePath]) {
      const { tools } = await cl.listTools();
      const names = tools.map((t) => t.name);
      assert.equal(names.includes("like_song"), false, "like_song must NOT exist");
      assert.equal(names.includes("follow_singer"), false, "follow_singer must NOT exist");
      assert.deepEqual(
        [...names].sort(),
        [...EXPECTED_READ_TOOLS, ...EXPECTED_WRITE_TOOLS].sort(),
      );
      for (const tool of tools) {
        if (EXPECTED_READ_TOOLS.includes(tool.name)) {
          assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} should have readOnlyHint=true`);
        } else {
          assert.equal(tool.annotations?.readOnlyHint, false, `${tool.name} should have readOnlyHint=false`);
        }
      }
    }

    // 6. Exercise EVERY SINGLE ONE of the 21 MCP tools!
    // (1) play
    const rPlay = await clientHttpPath.callTool({ name: "play", arguments: { mid: "001DEMO01" } });
    assert.equal(rPlay.isError, undefined);
    assert.match(textOf(rPlay), /Moonlit Harbor/);

    // (2) queue_add
    const rQueueAdd = await clientHttpPath.callTool({ name: "queue_add", arguments: { mid: "002DEMO02" } });
    assert.equal(rQueueAdd.isError, undefined);

    // (3) play_next
    const rPlayNext = await clientHttpPath.callTool({ name: "play_next", arguments: { mid: "003DEMO03" } });
    assert.equal(rPlayNext.isError, undefined);

    // (4) get_queue
    const rGetQueue = await clientSsePath.callTool({ name: "get_queue", arguments: {} });
    const qJson = JSON.parse(textOf(rGetQueue)) as { queue: { mid: string }[] };
    assert.deepEqual(qJson.queue.map((x) => x.mid), ["001DEMO01", "003DEMO03", "002DEMO02"]);

    // (5) queue_remove
    const rRemove = await clientHttpBearer.callTool({ name: "queue_remove", arguments: { index: 2 } });
    assert.equal(rRemove.isError, undefined);

    // (6) control
    const rControl = await clientSseBearer.callTool({
      name: "control",
      arguments: { action: "mode", mode: "shuffle" },
    });
    assert.equal(rControl.isError, undefined);

    // (7) now_playing
    const rNow = await clientHttpPath.callTool({ name: "now_playing", arguments: {} });
    const nowJson = JSON.parse(textOf(rNow)) as { playing: boolean; song: { mid: string }; mode: string };
    assert.equal(nowJson.song.mid, "001DEMO01");
    assert.equal(nowJson.mode, "shuffle");

    // (8) search
    const rSearch = await clientHttpPath.callTool({
      name: "search",
      arguments: { query: "Harbor", kind: "song" },
    });
    assert.ok((JSON.parse(textOf(rSearch)) as unknown[]).length >= 1);

    // (9) get_list (playlist / album / singer)
    const rGetList = await clientHttpPath.callTool({
      name: "get_list",
      arguments: { kind: "album", id: "008ALBUM01" },
    });
    assert.equal(JSON.parse(textOf(rGetList)).songs.length, 2);
    const rGetSingerList = await clientHttpPath.callTool({
      name: "get_list",
      arguments: { kind: "singer", id: "009SINGER1" },
    });
    assert.equal(JSON.parse(textOf(rGetSingerList)).songs.length, 2);

    // (10) leave_note
    const rLeaveNote = await clientHttpPath.callTool({
      name: "leave_note",
      arguments: { mid: "001DEMO01", at: 12, text: "Soft strings right here" },
    });
    assert.equal(rLeaveNote.isError, undefined);

    // (11) get_lyrics (includes attached note!)
    const rLyrics = await clientHttpPath.callTool({
      name: "get_lyrics",
      arguments: { mid: "001DEMO01" },
    });
    assert.match(textOf(rLyrics), /Soft strings right here/);

    // (12) get_notes
    const rNotes = await clientHttpPath.callTool({
      name: "get_notes",
      arguments: { mid: "001DEMO01" },
    });
    assert.equal((JSON.parse(textOf(rNotes)) as unknown[]).length, 1);

    // (13) save_to_echoes
    const rEchoes = await clientHttpPath.callTool({
      name: "save_to_echoes",
      arguments: { mid: "002DEMO02" },
    });
    assert.equal(rEchoes.isError, undefined);

    // (14) keep & (15) unkeep
    const rKeep = await clientHttpPath.callTool({ name: "keep", arguments: { mid: "003DEMO03" } });
    assert.equal(rKeep.isError, undefined);
    const rBrowseKeep = await clientHttpPath.callTool({ name: "browse", arguments: { shelf: "kept" } });
    assert.equal((JSON.parse(textOf(rBrowseKeep)) as unknown[]).length, 1);
    const rUnkeep = await clientHttpPath.callTool({ name: "unkeep", arguments: { mid: "003DEMO03" } });
    assert.equal(rUnkeep.isError, undefined);

    // (16) browse (echoes)
    const rBrowseEchoes = await clientHttpPath.callTool({ name: "browse", arguments: { shelf: "echoes" } });
    assert.ok(JSON.parse(textOf(rBrowseEchoes)).total >= 2);

    // (17) share_song (AI -> user player Shares page)
    const rShareSong = await clientHttpPath.callTool({
      name: "share_song",
      arguments: { mid: "001DEMO01", lines: [1, 0, 1], note: "Listen to these two lines" },
    });
    assert.equal(rShareSong.isError, undefined);
    const playerShares = listPlayerShares(getDb());
    assert.equal(playerShares.length, 1);
    assert.equal(playerShares[0]!.sender, "him");
    assert.equal(playerShares[0]!.lyrics.length, 2);

    // (18) check_mailbox: immediate user share appears; future scheduled share stays hidden until due!
    const shareNowRes = await fetch(`${baseUrl}/api/una-aure`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        action: "share",
        mid: "002DEMO02",
        pos: 30,
        lyrics: [{ text: "Lanterns on the water" }],
        note: "给你听这句",
      }),
    });
    assert.equal(shareNowRes.status, 200);

    const futureMs = Date.now() + 2 * 3600_000;
    const fp = zonedParts(futureMs);
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const futureWall = `${fp.year}-${pad2(fp.month)}-${pad2(fp.day)}T${pad2(fp.hour)}:${pad2(fp.minute)}`;
    const shareLaterRes = await fetch(`${baseUrl}/api/una-aure`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        action: "share",
        mid: "003DEMO03",
        pos: 0,
        lyrics: [],
        note: "明晚再拆",
        deliverAt: futureWall,
      }),
    });
    assert.equal(shareLaterRes.status, 200);

    const rMailbox1 = await clientHttpPath.callTool({ name: "check_mailbox", arguments: {} });
    const mb1 = JSON.parse(textOf(rMailbox1)) as { shares: { song: { mid: string }; note?: string }[] };
    assert.deepEqual(mb1.shares.map((i) => i.song.mid), ["002DEMO02", "001DEMO01"]);

    // Advance scheduled share to due time and run scheduler delivery
    runDueScheduledShares(getDb(), futureMs + 120_000);
    const rMailbox2 = await clientHttpPath.callTool({ name: "check_mailbox", arguments: {} });
    const mb2 = JSON.parse(textOf(rMailbox2)) as { shares: { song: { mid: string } }[] };
    assert.deepEqual(mb2.shares.map((i) => i.song.mid), ["003DEMO03", "002DEMO02", "001DEMO01"]);

    // (19) listen (returns quickly without hanging!) & (20) listen_result
    const tStart = Date.now();
    const rListen = await clientHttpPath.callTool({
      name: "listen",
      arguments: { mid: "001DEMO01" },
    });
    assert.ok(Date.now() - tStart < 6000, "listen must return quickly without blocking");
    const listenJson = JSON.parse(textOf(rListen)) as { status?: string; listening?: boolean };
    assert.ok(listenJson.listening === true || typeof listenJson.status === "string");

    // Simulate completed ear record and fetch via listen_result
    getDb()
      .prepare(
        `INSERT INTO una_ear (mid, title, artist, status, signal, segments, summary, model, error, updated_at)
         VALUES ('001DEMO01', 'Moonlit Harbor', 'Harbor Ensemble', 'done', '{"key":"D 大调","bpm":92}', '[{"start":0,"end":60,"text":"温柔弦乐开场"}]', '海港夜色般安静舒展', 'demo-model', '', ?)
         ON CONFLICT (mid) DO UPDATE SET status='done', signal=excluded.signal, segments=excluded.segments, summary=excluded.summary`,
      )
      .run(Date.now());
    const rListenRes = await clientHttpPath.callTool({
      name: "listen_result",
      arguments: { mid: "001DEMO01" },
    });
    const lrJson = JSON.parse(textOf(rListenRes)) as { status: string; summary: string };
    assert.equal(lrJson.status, "done");
    assert.equal(lrJson.summary, "海港夜色般安静舒展");

    // (21) queue_clear
    const rClear = await clientHttpPath.callTool({ name: "queue_clear", arguments: {} });
    assert.equal(rClear.isError, undefined);

    // 7. Key Rotation: rotating path & bearer keys immediately invalidates old keys and accepts new keys!
    const rotPathRes = await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ action: "rotate-mcp-key", kind: "path" }),
    });
    const rotPathJson = (await rotPathRes.json()) as { secret: string };
    assert.ok(rotPathJson.secret && rotPathJson.secret !== keys0.path);

    const oldPathProbe = await fetch(`${baseUrl}/mcp/${keys0.path}`, { method: "POST" });
    assert.equal(oldPathProbe.status, 401, "old path secret must immediately return 401 after rotation");

    const clientNewPath = new Client({ name: "test-new-path", version: "1.0.0" });
    openClients.push(clientNewPath);
    await clientNewPath.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp/${rotPathJson.secret}`)),
    );
    const { tools: toolsAfterRot } = await clientNewPath.listTools();
    assert.equal(toolsAfterRot.length, 21);

    const rotBearerRes = await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ action: "rotate-mcp-key", kind: "bearer" }),
    });
    const rotBearerJson = (await rotBearerRes.json()) as { secret: string };
    assert.ok(rotBearerJson.secret && rotBearerJson.secret !== keys0.bearer);

    const oldBearerProbe = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { Authorization: `Bearer ${keys0.bearer}` },
    });
    assert.equal(oldBearerProbe.status, 401, "old bearer secret must immediately return 401 after rotation");

    // 8. Access logs must NEVER contain URL path secrets!
    const combinedLogs = accessLogs.join("\n");
    assert.ok(combinedLogs.includes("/mcp/[REDACTED]"));
    assert.ok(combinedLogs.includes("/sse/[REDACTED]"));
    assert.ok(!combinedLogs.includes(keys0.path), "access logs must never contain old path secret");
    assert.ok(!combinedLogs.includes(rotPathJson.secret), "access logs must never contain rotated path secret");

    // 9. Hardening (origin, body size, SSE endpoint frame, session lifetime, ear status)
    const bearerNow = rotBearerJson.secret;
    const pathNow = rotPathJson.secret;
    const initBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    });
    const mcpHeaders = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${bearerNow}`,
    };

    // 9a. Untrusted browser Origin → 403 on every MCP entry; allowed origin and no Origin pass
    for (const [path, method] of [
      ["/mcp", "POST"],
      [`/mcp/${pathNow}`, "POST"],
      ["/sse", "GET"],
      ["/messages?sessionId=x", "POST"],
    ] as const) {
      const r = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { ...mcpHeaders, Origin: "https://evil.example" },
        ...(method === "POST" ? { body: initBody } : {}),
      });
      assert.equal(r.status, 403, `untrusted origin must be refused on ${path}`);
      await r.body?.cancel();
    }
    process.env.MCP_ALLOWED_ORIGINS = "https://inspector.example";
    try {
      const okOrigin = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { ...mcpHeaders, Origin: "https://inspector.example" },
        body: initBody,
      });
      assert.equal(okOrigin.status, 200);
      await okOrigin.body?.cancel();
    } finally {
      delete process.env.MCP_ALLOWED_ORIGINS;
    }

    // 9c. The legacy SSE endpoint frame never carries the path secret; the session id is the
    //     credential for that session only, and it does not work for a Bearer session.
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/sse/${pathNow}`, { signal: sseAbort.signal });
    const reader = sseRes.body!.getReader();
    let firstFrame = "";
    while (!firstFrame.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) break;
      firstFrame += new TextDecoder().decode(value);
    }
    assert.match(firstFrame, /event: endpoint\ndata: \/messages\?sessionId=/);
    assert.ok(!firstFrame.includes(pathNow), "SSE endpoint frame must not contain the path secret");
    const ssePathSid = /sessionId=([0-9a-f-]+)/.exec(firstFrame)![1]!;
    const postMsg = (sid: string, headers: Record<string, string> = {}) =>
      fetch(`${baseUrl}/messages?sessionId=${sid}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: initBody,
      });
    const okMsg = await postMsg(ssePathSid);
    assert.equal(okMsg.status, 202);
    const wrongBearerMsg = await postMsg(ssePathSid, { Authorization: "Bearer nope" });
    assert.equal(wrongBearerMsg.status, 401);
    const bearerOnPathSession = await postMsg(ssePathSid, { Authorization: `Bearer ${bearerNow}` });
    assert.equal(bearerOnPathSession.status, 404, "a session is bound to the auth kind it was opened with");

    // The rotated Bearer connects
    const clientNewBearer = new Client({ name: "test-new-bearer", version: "1.0.0" });
    openClients.push(clientNewBearer);
    await clientNewBearer.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${bearerNow}` } },
      }),
    );
    assert.equal((await clientNewBearer.listTools()).tools.length, 21);
    // Rotating the path secret closes that session: its id stops working at once
    const rot2 = await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ action: "rotate-mcp-key", kind: "path" }),
    });
    assert.equal(rot2.status, 200);
    await rot2.body?.cancel();
    assert.equal((await postMsg(ssePathSid)).status, 404);
    sseAbort.abort();
    await reader.cancel().catch(() => {});
    // A path rotation leaves Bearer sessions alive; the stream opened with the old Bearer was
    // closed by the earlier Bearer rotation
    assert.equal((await clientNewBearer.listTools()).tools.length, 21);
    await assert.rejects(clientSseBearer.listTools());


    // 9d. listen_result is really read-only
    const listenRows = () =>
      JSON.stringify(getDb().prepare("SELECT id, delivered FROM una_his_listen ORDER BY id").all());
    const beforeRows = listenRows();
    await clientNewBearer.callTool({ name: "listen_result", arguments: { mid: "001DEMO01" } });
    assert.equal(listenRows(), beforeRows);

    // 9e. A known, finished song listens without touching QQ, even when QQ hangs
    _setRpcForTest(() => new Promise(() => {}));
    const tFast = Date.now();
    const rFast = await clientNewBearer.callTool({ name: "listen", arguments: { mid: "001DEMO01" } });
    assert.ok(Date.now() - tFast < 1500, "cached listen must not wait for QQ");
    assert.equal((JSON.parse(textOf(rFast)) as { status: string }).status, "done");
    // An unknown song with QQ hanging gives up at the deadline instead of holding the client
    const tSlow = Date.now();
    const rSlow = await clientNewBearer.callTool({ name: "listen", arguments: { mid: "009SLOW09" } });
    assert.equal(rSlow.isError, true);
    assert.ok(Date.now() - tSlow < 12_000);
    installFakeQqRpc();

    // 9f. An ear job that expired before it ran reads as failed, not "listening" forever
    const db = getDb();
    db.prepare(
      `INSERT INTO una_ear (mid, title, artist, status, signal, segments, summary, model, error, updated_at)
       VALUES ('002DEMO02', 'x', 'y', 'pending', '', '[]', '', '', '', ?)
       ON CONFLICT (mid) DO UPDATE SET status = 'pending'`,
    ).run(Date.now());
    db.prepare(
      `INSERT INTO job (kind, dedupe_key, payload, status, attempts, max_attempts, due_at, expires_at, created_at)
       VALUES ('una_ear', 'una_ear:002DEMO02', '{}', 'pending', 0, 2, ?, ?, ?)`,
    ).run(Date.now() + 60_000, Date.now() - 1, Date.now() - 10_000);
    const rExpired = await clientNewBearer.callTool({ name: "listen_result", arguments: { mid: "002DEMO02" } });
    assert.equal((JSON.parse(textOf(rExpired)) as { status: string }).status, "failed");

    // 9g. Idle sessions are reclaimed by the timer path, not only by new traffic
    assert.ok(mcpSessionCounts().streamable > 0);
    pruneIdleMcpSessions(Date.now() + 3 * 3600 * 1000);
    assert.deepEqual(mcpSessionCounts(), { streamable: 0, sse: 0 });

    // 9h. Bodies are capped on actual bytes, also without Content-Length (last: a refused
    //     upload leaves its keep-alive connection unusable for the client)
    // Chunked upload with no Content-Length; stops writing as soon as the server answers.
    const chunkedPost = (path: string, bytes: number, headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(`${baseUrl}${path}`, {
          method: "POST",
          headers: { ...headers, "Transfer-Encoding": "chunked", Connection: "close" },
        });
        let answered = false;
        req.on("response", (res) => {
          answered = true;
          resolve(res.statusCode ?? 0);
          res.resume();
          req.destroy();
        });
        req.on("error", (err) => (answered ? undefined : reject(err)));
        let sent = 0;
        const pump = () => {
          while (!answered && sent < bytes) {
            const n = Math.min(64 * 1024, bytes - sent);
            sent += n;
            if (!req.write(Buffer.alloc(n, 32))) return void req.once("drain", pump);
          }
          if (!answered) req.end();
        };
        pump();
      });
    assert.equal(await chunkedPost("/mcp", 5 * 1024 * 1024, mcpHeaders), 413);
    assert.equal(
      await chunkedPost("/api/auth/login", 64 * 1024, { "Content-Type": "application/json" }),
      413,
    );

  } finally {
    stopScheduler();
    for (const cl of openClients) {
      await cl.close().catch(() => {});
    }
    await closeMcpSessions();
    _setRpcForTest();
    _resetQqCacheForTest();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
