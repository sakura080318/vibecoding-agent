import { createInterface } from "node:readline";
import { Agent, type StreamFn } from "@earendil-works/pi-agent-core";
import { registerBuiltInApiProviders, streamSimple } from "@earendil-works/pi-ai/compat";
import { buildModel, configIsReady, loadConfig, DEFAULT_MODEL } from "./config.ts";
import { GAME_TOOLS } from "./tools.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { Ui } from "./ui.ts";
import { BOLD, CYAN, DIM, RESET, YELLOW } from "./colors.ts";
import { runCommand } from "./commands.ts";
import { SessionTracker, freshSessionId } from "./session-store.ts";
 
registerBuiltInApiProviders();

const BANNER = `==================================================
  VibeCoding Agent · 小游戏制造机
  描述你的想法，我来把它做成可以玩的小游戏
==================================================`;

class LineQueue {
  private pending: string[] = [];
  private waiter: ((line: string) => void) | undefined;
  private closed = false;

  push(line: string): void {
    if (this.waiter !== undefined) {
      const resolve = this.waiter;
      this.waiter = undefined;
      resolve(line);
    } else {
      this.pending.push(line);
    }
  }

  close(): void {
    this.closed = true;
    if (this.waiter !== undefined) {
      const resolve = this.waiter;
      this.waiter = undefined;
      resolve("");
    }
  }

  async next(): Promise<string | null> {
    if (this.pending.length > 0) {
      return this.pending.shift() as string;
    }
    if (this.closed) {
      return null;
    }
    return new Promise<string>((resolve) => {
      this.waiter = resolve;
    });
  }

  cancelWaiter(): void {
    this.waiter = undefined;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--version")) {
    console.log("vibecoding-agent 0.2.0-ts");
    return;
  }

  const config = loadConfig();
  console.log(`${CYAN}${BOLD}${BANNER}${RESET}`);
  console.log(`  模型：${config.modelId}${DIM}（环境变量 VIBE_MODEL 可切换）${RESET}`);
  console.log(`  游戏目录：GAMES_DIR（games/）`);

  if (!configIsReady(config)) {
    console.log();
    console.log(`${YELLOW}  尚未配置模型服务。请先设置环境变量：${RESET}`);
    console.log(`    $env:VIBE_API_KEY   你的 API Key（必填）`);
    console.log(`    $env:VIBE_BASE_URL  接口地址，默认 https://api.openai.com/v1`);
    console.log(`    $env:VIBE_MODEL     模型名，默认 ${DEFAULT_MODEL}`);
    console.log(`  例如（DeepSeek）：$env:VIBE_API_KEY="sk-xxx"; $env:VIBE_BASE_URL="https://api.deepseek.com/v1"; $env:VIBE_MODEL="deepseek-chat"`);
  }

  const streamFn: StreamFn = (model, context, options) => streamSimple(model, context, options);


  const continueFlag = args.includes("-c") || args.includes("--continue");
  const sessionId = freshSessionId();

  const agent = new Agent({
    initialState: {
      systemPrompt: SYSTEM_PROMPT,
      model: buildModel(config),
      tools: GAME_TOOLS,
    },
    streamFn,
    getApiKey: () => config.apiKey,
    sessionId,
  });

  const tracker = new SessionTracker(agent, sessionId);
  if (continueFlag) {
    const restored = await tracker.restoreLatest();
    if (restored) {
      console.log(`${DIM}  已续接会话 ${tracker.sessionId}${RESET}`);
    } else {
      console.log(`${YELLOW}  没有可续接的历史会话，已创建新会话。${RESET}`);
    }
  }

  const ui = new Ui();
  ui.attach(agent);

  agent.subscribe(async (event) => {
    if (event.type === "agent_end") {
      try {
        await tracker.persistNewMessages();
      } catch (error) {
        console.log(`  ${YELLOW}会话保存失败：${String(error)}${RESET}`);
      }
    }
  });

  const taskText = args.filter((a) => !a.startsWith("-")).join(" ").trim();
  if (taskText) {
    await agent.prompt(taskText);
    await agent.waitForIdle();
    return;
  }

  console.log(`${DIM}  运行中直接输入可插话（/later 开头则排队），Ctrl+C 打断，/help 查看命令${RESET}`);
  const lines = new LineQueue();
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line: string) => lines.push(line.trim()));
  rl.on("close", () => lines.close());


  rl.on("SIGINT", () => {
    if (agent.state.isStreaming) {
      agent.abort();
      ui.onInterrupted();
    } else {
      console.log();
      process.exit(0);
    }
  });

  while (true) {
    console.log();
    const text = await lines.next();
    if (text === null) {
      break; 
    }
    if (!text) {
      continue; 
    }

    if (text.startsWith("/")) {
      await runCommand(agent, text, tracker);
      continue;
    }

    try {
      const runPromise = (async () => {
        await agent.prompt(text);
        await agent.waitForIdle();
      })();

      while (agent.state.isStreaming) {
        const outcome = await Promise.race([
          lines.next().then((line) => ({ kind: "line" as const, line })),
          runPromise.then(() => ({ kind: "done" as const })),
        ]);
        if (outcome.kind === "done") {
          lines.cancelWaiter();
          break;
        }
        const line = outcome.line;
        if (line === null) {
          break; 
        }
        if (!line) {
          continue;
        }

        if (line.startsWith("/later ")) {
          const message = line.slice("/later ".length).trim();
          if (message) {
            agent.followUp({ role: "user", content: message, timestamp: Date.now() });
            console.log(`  ${DIM}已排队，当前任务完成后处理：${message}${RESET}`);
          }
        } else if (line.startsWith("/")) {
          console.log(`  ${YELLOW}命令请在当前任务结束后再输入${RESET}`);
        } else {
          agent.steer({ role: "user", content: line, timestamp: Date.now() });
          console.log(`  ${DIM}已插话，当前回合结束后生效：${line}${RESET}`);
        }
      }

      await runPromise;
    } catch (error) {
      console.log(`  ${YELLOW}本轮执行出错：${String(error)}${RESET}`);
    }
  }
  rl.close();
}

main().catch((error) => {
  console.error("启动失败：", error);
  process.exit(1);
});
