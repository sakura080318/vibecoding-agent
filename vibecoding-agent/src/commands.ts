import type { Agent } from "@earendil-works/pi-agent-core";
import type { SessionTracker } from "./session-store.ts";
import { GAME_TOOLS, GAMES_DIR } from "./tools.ts";
import { previewBaseUrl, startPreviewServer } from "./preview.ts";
import { DIM, RESET } from "./colors.ts";

export const HELP_TEXT = `可用命令：
  /help            显示本帮助
  /new             开始新会话（写入新的会话文件）
  /tree            查看会话历史树（每个节点带编号）
  /tree <编号>     跳到该节点所在的分支，从那里继续
  /fork            把当前分支复制成一个新会话文件
  /later <消息>    任务运行中排队（运行中直接输入的文字会立刻插话）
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

export async function runCommand(agent: Agent, text: string, tracker: SessionTracker): Promise<void> {
  const [name, argument = ""] = text.trim().split(/\s+/);

  if (name === "/quit" || name === "/exit" || name === "/q") {
    process.exit(0);
  }

  if (name === "/help") {
    console.log(HELP_TEXT);
  } else if (name === "/new") {
    tracker.startNew();
    console.log(`${DIM}已开始新会话 ${tracker.sessionId}（历史保留在原会话文件里）${RESET}`);
  } else if (name === "/tree") {
    if (!argument) {
      const view = tracker.treeView();
      console.log(view === "" ? "（空会话，还没有任何历史）" : view);
      console.log(`${DIM}用 /tree <编号> 跳到对应节点所在的分支${RESET}`);
    } else {
      const index = Number.parseInt(argument, 10);
      console.log(await tracker.switchToNode(index));
    }
  } else if (name === "/fork") {
    const newId = await tracker.fork();
    console.log(`${DIM}已把当前分支复制到新会话 ${newId}，之后在这里继续${RESET}`);
  } else if (name === "/later") {
    console.log("当前没有正在运行的任务，直接输入消息即可，无需排队。");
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
    console.log(tracker.branchInfo());
  } else if (name === "/model") {
    console.log(`当前模型：${agent.state.model.id}（用环境变量 VIBE_MODEL 可切换）`);
  } else {
    console.log(`未知命令：${name}。输入 /help 查看可用命令。`);
  }
}
