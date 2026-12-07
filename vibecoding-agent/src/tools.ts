import { exec } from "node:child_process";
import { mkdir, readFile, readdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";

export const GAMES_DIR = path.resolve(import.meta.dirname, "..", "games");

function textResult(text: string): AgentToolResult<undefined> {
  return { content: [{ type: "text", text }], details: undefined };
}

function safeGamePath(filename: string): string {
  const trimmed = filename.trim();
  if (!trimmed) {
    throw new Error("文件名不能为空");
  }
  const cleaned = trimmed.replace(/[^0-9A-Za-z_.\-\u4e00-\u9fff]/g, "_");
  const withSuffix = cleaned.endsWith(".html") ? cleaned : cleaned + ".html";
  return path.join(GAMES_DIR, withSuffix);
}

async function writeGame(filename: string, html: string): Promise<AgentToolResult<undefined>> {
  const trimmedHtml = html.trim();
  if (!trimmedHtml) {
    return textResult("写入失败：html 参数是空的，请提供完整的 HTML 代码。");
  }
  const target = safeGamePath(filename);
  await mkdir(GAMES_DIR, { recursive: true });
  await writeFile(target, trimmedHtml, "utf-8");
  const sizeKb = (await stat(target)).size / 1024;
  return textResult(
    `已写入 ${path.basename(target)}（${sizeKb.toFixed(1)} KB）。可以调用 open_in_browser 让用户试玩。`,
  );
}

async function readGame(filename: string): Promise<AgentToolResult<undefined>> {
  const target = safeGamePath(filename);
  try {
    const source = await readFile(target, "utf-8");
    return textResult(source);
  } catch {
    return textResult(`文件不存在：${path.basename(target)}。可以先调用 list_games 查看现有游戏。`);
  }
}

async function listGames(): Promise<AgentToolResult<undefined>> {
  let names: string[];
  try {
    names = await readdir(GAMES_DIR);
  } catch {
    return textResult("games 目录还没有任何游戏。");
  }
  const lines: string[] = [];
  for (const name of names.filter((n) => n.endsWith(".html")).sort()) {
    const sizeKb = (await stat(path.join(GAMES_DIR, name))).size / 1024;
    lines.push(`- ${name}（${sizeKb.toFixed(1)} KB）`);
  }
  if (lines.length === 0) {
    return textResult("games 目录还没有任何游戏。");
  }
  return textResult("现有的游戏：\n" + lines.join("\n"));
}

function openBrowser(url: string): void {
  if (process.platform === "win32") {
    exec(`start "" "${url}"`);
  } else if (process.platform === "darwin") {
    exec(`open "${url}"`);
  } else {
    exec(`xdg-open "${url}"`);
  }
}

async function openInBrowser(filename: string): Promise<AgentToolResult<undefined>> {
  const target = safeGamePath(filename);
  try {
    await stat(target);
  } catch {
    return textResult(`文件不存在：${path.basename(target)}。可以先调用 list_games 查看现有游戏。`);
  }
  const { startPreviewServer, previewBaseUrl, previewGameUrl } = await import("./preview.ts");
  const started = startPreviewServer();
  const url = previewGameUrl(path.basename(target));
  openBrowser(url);
  if (started) {
    return textResult(`预览服务器已启动（${previewBaseUrl()}），并已在浏览器打开：${url}`);
  }
  return textResult(`已在浏览器打开：${url}`);
}

const FILENAME_SCHEMA = {
  type: "object" as const,
  properties: {
    filename: { type: "string", description: "游戏文件名，例如 snake.html 或 flappy_bird.html" },
  },
  required: ["filename"],
};

export const GAME_TOOLS: AgentTool[] = [
  {
    name: "write_game",
    label: "写入游戏",
    description:
      "把一个完整的单文件 HTML5 小游戏写入 games 目录。html 参数必须是从 <!DOCTYPE html> 开始的完整可运行代码。",
    parameters: {
      type: "object",
      properties: {
        filename: { type: "string", description: "游戏文件名，例如 snake.html 或 flappy_bird.html" },
        html: { type: "string", description: "完整的 HTML 页面代码，内联全部 CSS 和 JavaScript" },
      },
      required: ["filename", "html"],
    },
    execute: async (_toolCallId, params) => {
      const args = params as { filename: string; html: string };
      return writeGame(args.filename, args.html);
    },
  },
  {
    name: "read_game",
    label: "读取游戏",
    description: "读取 games 目录下某个游戏文件的完整源码，修改已有游戏前先调用它。",
    parameters: FILENAME_SCHEMA,
    execute: async (_toolCallId, params) => {
      return readGame((params as { filename: string }).filename);
    },
  },
  {
    name: "list_games",
    label: "列出游戏",
    description: "列出 games 目录里已有的全部游戏文件。",
    parameters: { type: "object", properties: {} },
    execute: async () => listGames(),
  },
  {
    name: "open_in_browser",
    label: "浏览器打开",
    description: "在用户的默认浏览器里打开某个游戏供试玩。写完游戏后应立即调用。",
    parameters: FILENAME_SCHEMA,
    execute: async (_toolCallId, params) => {
      return openInBrowser((params as { filename: string }).filename);
    },
  },
];
