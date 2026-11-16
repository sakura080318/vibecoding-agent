import type { Agent } from "@earendil-works/pi-agent-core";
import { GAME_TOOLS, GAMES_DIR } from "./tools.ts";
import { previewBaseUrl, startPreviewServer } from "./preview.ts";
import { DIM, RESET } from "./colors.ts";

export const HELP_TEXT = `可用命令：
  /help            显示本帮助
  /new             开始新会话（清空当前对话历史）
  /games           列出已生成的游戏
  /open <文件名>   在浏览器中打开某个游戏
  /serve           启动本地预览服务器
  /session         查看当前会话信息
  /model           查看当前使用的模型
  /quit            退出`;

async function runToolByName(name: string, params: Record<string, unknown> = {}): Promise<string> {
  const tool = GAME_TOOLS.find((t) => t.name === name);
  if (tool === undefined) {
    return `未知工具：${name}`;
  }
  const result = await tool.execute("local-command", params);
  const first = result.content[0];
  return typeof first?.text === "string" ? first.text : "";
}

export async function runCommand(agent: Agent, text: string): Promise<void> {
  const [name, argument = ""] = text.trim().split(/\s+/);

  if (name === "/quit" || name === "/exit" || name === "/q") {
    process.exit(0);
  }

  if (name === "/help") {
    console.log(HELP_TEXT);
  } else if (name === "/new") {
    agent.reset();
    console.log(`${DIM}已开始新会话（${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}）${RESET}`);
  } else if (name === "/games") {
    console.log(await runToolByName("list_games"));
  } else if (name === "/open") {
    if (!argument) {
      console.log("用法：/open <文件名>，例如 /open snake.html");
    } else {
      console.log(await runToolByName("open_in_browser", { filename: argument }));
    }
  } else if (name === "/serve") {
    startPreviewServer();
    console.log(`预览服务器地址：${previewBaseUrl()}（游戏目录：${GAMES_DIR}）`);
  } else if (name === "/session") {
    console.log(`当前会话共 ${agent.state.messages.length} 条消息`);
  } else if (name === "/model") {
    console.log(`当前模型：${agent.state.model.id}（用环境变量 VIBE_MODEL 可切换）`);
  } else {
    console.log(`未知命令：${name}。输入 /help 查看可用命令。`);
  }
}
