/** 会话持久化：把 Agent 的消息历史保存成 JSON 文件，支持下次续接。 */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

const SESSIONS_DIR = path.resolve(import.meta.dirname, "..", ".vibe", "sessions");

export async function saveSession(sessionId: string, messages: AgentMessage[]): Promise<void> {
  await mkdir(SESSIONS_DIR, { recursive: true });
  const data = JSON.stringify({ id: sessionId, messages }, null, 2);
  await writeFile(path.join(SESSIONS_DIR, sessionId + ".json"), data, "utf-8");
}

export async function loadLatestSession(): Promise<{ id: string; messages: AgentMessage[] } | null> {
  let files: string[];
  try {
    files = (await readdir(SESSIONS_DIR)).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return null; 
  }
  if (files.length === 0) {
    return null;
  }
  const raw = await readFile(path.join(SESSIONS_DIR, files[files.length - 1]), "utf-8");
  const data = JSON.parse(raw) as { id: string; messages: AgentMessage[] };
  return data;
}
