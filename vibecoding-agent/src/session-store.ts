import { appendFile, mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Agent, AgentMessage } from "@earendil-works/pi-agent-core";

const SESSIONS_DIR = path.resolve(import.meta.dirname, "..", ".vibe", "sessions");

export interface SessionEntry {
  id: string;
  parentId: string | null; 
  timestamp: string;
  message: AgentMessage;
}

export interface TreeNode {
  entry: SessionEntry;
  depth: number;
  index: number; 
}

export function freshSessionId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function sessionFilePath(sessionId: string): string {
  return path.join(SESSIONS_DIR, sessionId + ".jsonl");
}

async function appendLines(sessionId: string, lines: string[]): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  await mkdir(SESSIONS_DIR, { recursive: true });
  await appendFile(sessionFilePath(sessionId), lines.join("\n") + "\n", "utf-8");
}

async function appendEntries(sessionId: string, entries: SessionEntry[]): Promise<void> {
  const lines = entries.map((entry) => JSON.stringify({ type: "entry", ...entry }));
  await appendLines(sessionId, lines);
}

async function readEntries(sessionId: string): Promise<SessionEntry[]> {
  let raw: string;
  try {
    raw = await readFile(sessionFilePath(sessionId), "utf-8");
  } catch {
    return [];
  }
  const entries: SessionEntry[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const parsed = JSON.parse(trimmed) as { type?: string; id?: string; message?: AgentMessage };
      if (parsed.type === "entry" && parsed.id && parsed.message) {
        entries.push(parsed as unknown as SessionEntry);
      }
    } catch {
      // 跳过解析失败的行
    }
  }
  return entries;
}

async function readLeafId(sessionId: string, entries: SessionEntry[]): Promise<string | null> {
  let raw: string;
  try {
    raw = await readFile(sessionFilePath(sessionId), "utf-8");
  } catch {
    return null;
  }
  let leafId: string | null = null;
  for (const line of raw.split("\n")) {
    try {
      const parsed = JSON.parse(line) as { type?: string; id?: string };
      if (parsed.type === "leaf" && parsed.id) {
        leafId = parsed.id;
      }
    } catch {
    }
  }
  if (leafId !== null) {
    return leafId;
  }
  return entries.length > 0 ? entries[entries.length - 1].id : null;
}

async function findLatestSession(): Promise<{ id: string; legacyJson: boolean } | null> {
  let files: string[];
  try {
    files = await readdir(SESSIONS_DIR);
  } catch {
    return null; 
  }
  const jsonlFiles = files.filter((f) => f.endsWith(".jsonl")).sort();
  if (jsonlFiles.length > 0) {
    return { id: jsonlFiles[jsonlFiles.length - 1].replace(/\.jsonl$/, ""), legacyJson: false };
  }
  const legacyFiles = files.filter((f) => f.endsWith(".json")).sort();
  if (legacyFiles.length > 0) {
    return { id: legacyFiles[legacyFiles.length - 1].replace(/\.json$/, ""), legacyJson: true };
  }
  return null;
}

async function readLegacyJson(sessionId: string): Promise<SessionEntry[]> {
  try {
    const raw = await readFile(path.join(SESSIONS_DIR, sessionId + ".json"), "utf-8");
    const data = JSON.parse(raw) as { messages?: AgentMessage[] };
    const messages = Array.isArray(data.messages) ? data.messages : [];
    const entries: SessionEntry[] = [];
    let parent: string | null = null;
    for (const message of messages) {
      const entry: SessionEntry = {
        id: randomUUID(),
        parentId: parent,
        timestamp: new Date().toISOString(),
        message,
      };
      entries.push(entry);
      parent = entry.id;
    }
    return entries;
  } catch {
    return [];
  }
}

function buildPath(entries: SessionEntry[], leafId: string | null): SessionEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const path: SessionEntry[] = [];
  let current = leafId === null ? undefined : byId.get(leafId);
  while (current !== undefined) {
    path.push(current);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return path.reverse();
}

function listNodes(entries: SessionEntry[]): TreeNode[] {
  const knownIds = new Set(entries.map((entry) => entry.id));
  const children = new Map<string | null, SessionEntry[]>();
  for (const entry of entries) {
    const key = entry.parentId !== null && knownIds.has(entry.parentId) ? entry.parentId : null;
    const list = children.get(key) ?? [];
    list.push(entry);
    children.set(key, list);
  }
  const nodes: TreeNode[] = [];
  const visit = (entry: SessionEntry, depth: number) => {
    nodes.push({ entry, depth, index: nodes.length + 1 });
    for (const child of children.get(entry.id) ?? []) {
      visit(child, depth + 1);
    }
  };
  for (const root of children.get(null) ?? []) {
    visit(root, 0);
  }
  return nodes;
}

function messageSummary(message: AgentMessage): string {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && "text" in block) {
      parts.push(String((block as { text: unknown }).text));
    } else if (block && typeof block === "object" && "name" in block) {
      parts.push(`调用 ${String((block as { name: unknown }).name)}()`);
    }
  }
  return parts.join(" ");
}

export function renderTree(entries: SessionEntry[], leafId: string | null): string {
  const nodes = listNodes(entries);
  const nodeById = new Map<string, TreeNode>();
  for (const node of nodes) {
    nodeById.set(node.entry.id, node);
  }
  const childrenOf = new Map<string | null, TreeNode[]>();
  for (const node of nodes) {
    const parent = node.entry.parentId === null ? undefined : nodeById.get(node.entry.parentId);
    const key = parent ? parent.entry.id : null;
    const list = childrenOf.get(key) ?? [];
    list.push(node);
    childrenOf.set(key, list);
  }

  const lines: string[] = [];
  const visit = (node: TreeNode, prefix: string, branch: string) => {
    const role = String((node.entry.message as { role?: unknown }).role ?? "message");
    const leafMark = node.entry.id === leafId ? " ← 当前" : "";
    const summary = messageSummary(node.entry.message).replace(/\s+/g, " ").slice(0, 40);
    lines.push(`${prefix}${branch}#${node.index} ${role}: ${summary}${leafMark}`);
    const childPrefix = prefix + (branch === "" || branch === "└─ " ? "   " : "│  ");
    const kids = childrenOf.get(node.entry.id) ?? [];
    kids.forEach((kid, i) => {
      const isLast = i === kids.length - 1;
      visit(kid, childPrefix, isLast ? "└─ " : "├─ ");
    });
  };
  for (const root of childrenOf.get(null) ?? []) {
    visit(root, "", "");
  }
  return lines.join("\n");
}

export class SessionTracker {
  sessionId: string;
  private readonly agent: Agent;
  private entries: SessionEntry[] = [];
  private branchEntries: SessionEntry[] = []; 
  private branchMessages: AgentMessage[] = []; 

  constructor(agent: Agent, sessionId: string) {
    this.agent = agent;
    this.sessionId = sessionId;
    agent.sessionId = sessionId;
  }

  async persistNewMessages(): Promise<void> {
    const current = this.agent.state.messages;

    let matched = 0;
    while (
      matched < current.length &&
      matched < this.branchMessages.length &&
      current[matched] === this.branchMessages[matched]
    ) {
      matched += 1;
    }
    if (matched === 0 && this.branchMessages.length > 0 && current.length > 0) {
      this.branchEntries = [];
      this.branchMessages = [];
    } else if (matched < this.branchMessages.length) {
      this.branchEntries = this.branchEntries.slice(0, matched);
      this.branchMessages = this.branchMessages.slice(0, matched);
    }
    if (matched >= current.length) {
      return; 
    }


    const newEntries: SessionEntry[] = [];
    let parent = this.branchEntries.length > 0 ? this.branchEntries[this.branchEntries.length - 1].id : null;
    for (let i = matched; i < current.length; i++) {
      const entry: SessionEntry = {
        id: randomUUID(),
        parentId: parent,
        timestamp: new Date().toISOString(),
        message: current[i],
      };
      newEntries.push(entry);
      parent = entry.id;
    }
    await appendEntries(this.sessionId, newEntries);
    this.entries.push(...newEntries);
    this.branchEntries = this.branchEntries.concat(newEntries);
    this.branchMessages = current.slice();
    await this.writeLeafMarker();
  }

  async restoreLatest(): Promise<boolean> {
    const found = await findLatestSession();
    if (found === null) {
      return false;
    }
    const entries = found.legacyJson ? await readLegacyJson(found.id) : await readEntries(found.id);
    if (entries.length === 0) {
      return false;
    }
    const leafId = found.legacyJson
      ? entries[entries.length - 1].id
      : await readLeafId(found.id, entries);

    this.sessionId = found.id;
    this.agent.sessionId = found.id;
    this.entries = entries;
    if (found.legacyJson) {
      await appendEntries(this.sessionId, entries);
    }
    this.applyBranch(leafId);
    await this.writeLeafMarker();
    return true;
  }

  startNew(): void {
    this.sessionId = freshSessionId();
    this.agent.sessionId = this.sessionId;
    this.entries = [];
    this.branchEntries = [];
    this.branchMessages = [];
    this.agent.reset();
  }

  async switchToNode(index: number): Promise<string> {
    if (this.agent.state.isStreaming) {
      return "Agent 正在运行，请等当前任务结束后再切换分支。";
    }
    const nodes = listNodes(this.entries);
    const target = nodes[index - 1];
    if (target === undefined) {
      return `编号 #${index} 不存在，当前共有 ${nodes.length} 个节点，先用 /tree 查看列表。`;
    }

    let leafId: string | null = target.entry.id;
    let resendText: string | undefined;
    if ((target.entry.message as { role?: string }).role === "user") {
      leafId = target.entry.parentId;
      resendText = messageSummary(target.entry.message);
    }
    this.applyBranch(leafId);
    await this.writeLeafMarker();

    if (leafId === null) {
      return "已回到会话最开头，从头开始新对话。";
    }
    if (resendText !== undefined) {
      return `已切到这条用户消息之前的位置，原消息是：「${resendText}」。重新输入（可修改）即可从那里继续。`;
    }
    return `已切换到 #${index} 所在分支，从这里继续对话。`;
  }

  async fork(): Promise<string> {
    const newId = freshSessionId();
    await appendEntries(newId, this.branchEntries);
    this.sessionId = newId;
    this.agent.sessionId = newId;
    this.entries = this.branchEntries.slice();
    await this.writeLeafMarker();
    return newId;
  }

  treeView(): string {
    const leafId = this.branchEntries.length > 0 ? this.branchEntries[this.branchEntries.length - 1].id : null;
    return renderTree(this.entries, leafId);
  }

  branchInfo(): string {
    const nodes = listNodes(this.entries);
    const leafId = this.branchEntries.length > 0 ? this.branchEntries[this.branchEntries.length - 1].id : null;
    const currentNode = nodes.find((node) => node.entry.id === leafId);
    const position = currentNode ? `叶子在第 #${currentNode.index} 个节点` : "空会话";
    return `会话 ${this.sessionId}：树共 ${nodes.length} 个节点，活跃分支 ${this.branchMessages.length} 条消息，${position}`;
  }

  private applyBranch(leafId: string | null): void {
    this.branchEntries = leafId === null ? [] : buildPath(this.entries, leafId);
    this.branchMessages = this.branchEntries.map((entry) => entry.message);
    if (this.branchMessages.length > 0) {
      this.agent.state.messages = this.branchMessages.slice();
    } else {
      this.agent.reset();
    }
  }

  private async writeLeafMarker(): Promise<void> {
    if (this.branchEntries.length === 0) {
      return;
    }
    const leafId = this.branchEntries[this.branchEntries.length - 1].id;
    await appendLines(this.sessionId, [JSON.stringify({ type: "leaf", id: leafId })]);
  }
}
