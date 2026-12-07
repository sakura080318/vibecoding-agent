import type { Model } from "@earendil-works/pi-ai";

export const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
export const DEFAULT_MODEL = "deepseek-flash";

export interface AppConfig {
  baseUrl: string;
  apiKey: string | undefined;
  modelId: string;
}

export function loadConfig(): AppConfig {
  return {
    baseUrl: (process.env.VIBE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    apiKey: process.env.VIBE_API_KEY,
    modelId: process.env.VIBE_MODEL || DEFAULT_MODEL,
  };
}

export function configIsReady(config: AppConfig): boolean {
  return Boolean(config.apiKey);
}

export function buildModel(config: AppConfig): Model<"openai-completions"> {
  return {
    id: config.modelId,
    name: config.modelId,
    api: "openai-completions",
    provider: "openai-compatible",
    baseUrl: config.baseUrl,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: false,
    contextWindow: 128000,
    maxTokens: 8192,
  };
}
