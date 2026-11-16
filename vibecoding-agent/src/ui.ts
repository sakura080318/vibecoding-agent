import type { Agent, AgentEvent } from "@earendil-works/pi-agent-core";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";

class Spinner {
  private frames = ["|", "/", "-", "\\"];
  private timer: NodeJS.Timeout | undefined;
  private index = 0;
  private readonly hint: string;

  constructor(hint: string) {
    this.hint = hint;
  }

  start(): void {
    this.timer = setInterval(() => {
      const frame = this.frames[this.index % this.frames.length];
      process.stdout.write(`\r  ${DIM}${frame} ${this.hint}…${RESET} `);
      this.index += 1;
    }, 120);
  }


  stop(): void {
    if (this.timer === undefined) {
      return;
    }
    clearInterval(this.timer);
    this.timer = undefined;
    process.stdout.write("\r" + " ".repeat(60) + "\r");
  }
}

function shortArguments(args: any): string {
  if (args === undefined || args === null) {
    return "";
  }
  const pieces: string[] = [];
  for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
    let text = String(value).replace(/\n/g, " ");
    if (text.length > 40) {
      text = text.slice(0, 40) + "…";
    }
    pieces.push(`${key}=${text}`);
  }
  return pieces.join(" ");
}

function resultText(result: any): string {
  const first = result?.content?.[0];
  return typeof first?.text === "string" ? first.text : "";
}

export class Ui {
  private spinner: Spinner | undefined;
  private printedText = false;

  attach(agent: Agent): void {
    agent.subscribe((event: AgentEvent) => this.onEvent(agent, event));
  }

  private onEvent(agent: Agent, event: AgentEvent): void {
    switch (event.type) {
      case "agent_start":
        this.printedText = false;
        break;

      case "turn_start":
        this.endText();
        this.spinner = new Spinner("思考中");
        this.spinner.start();
        break;

      case "message_start":
        if (event.message.role === "assistant") {
          this.stopSpinner();
        }
        break;

      case "message_update": {
        if (event.assistantMessageEvent.type === "text_delta") {
          this.printedText = true;
          process.stdout.write(event.assistantMessageEvent.delta);
        }
        break;
      }

      case "message_end":
        this.stopSpinner();
        break;

      case "tool_execution_start":
        this.endText();
        console.log(`  ${BOLD}${CYAN}● ${event.toolName} ${DIM}${shortArguments(event.args)}${RESET}`);
        break;

      case "tool_execution_end": {
        const result = event.result as AgentToolResult<unknown>;
        const firstLine = (resultText(result).split("\n")[0] || "").slice(0, 80);
        const color = firstLine.startsWith("已写入") ? GREEN : DIM;
        console.log(`    ${color}└ ${firstLine}${RESET}`);
        break;
      }

      case "turn_end":
        this.endText();
        break;

      case "agent_end":
        this.stopSpinner();
        this.endText();
        if (agent.state.errorMessage) {
          console.log(`  ${RED}✗ 错误：${agent.state.errorMessage}${RESET}`);
        }
        break;
    }
  }

  private stopSpinner(): void {
    if (this.spinner !== undefined) {
      this.spinner.stop();
      this.spinner = undefined;
    }
  }

  private endText(): void {
    this.stopSpinner();
    if (this.printedText) {
      process.stdout.write("\n");
      this.printedText = false;
    }
  }

  onInterrupted(): void {
    this.endText();
    console.log(`  ${YELLOW}（已中断本轮回答）${RESET}`);
  }
}
