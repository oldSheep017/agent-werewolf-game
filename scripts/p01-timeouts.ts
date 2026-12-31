import { ModelTimeout } from "../server/model-timeout";
import type { Audit } from "../server/engine";
import type { Provider } from "../server/provider";
import { defaultAI } from "../shared/ai-settings";

// Only the six-seat acceptance batch uses these deadlines. Rebuild the set
// from its own archives on restart, without rewriting the game's AI settings.
export class BatchTimeouts {
  private readonly slow = new Set<string>();

  observe(audits: Pick<Audit, "modelId" | "error" | "response">[]) {
    for (const a of audits) {
      if (
        a.modelId &&
        !a.response &&
        /^模型(?:流式)?请求超时/.test(a.error ?? "")
      ) {
        this.slow.add(a.modelId);
      }
    }
  }

  deadline(modelId?: string | null, configured = defaultAI.timeoutMs) {
    return Math.max(
      configured,
      modelId && this.slow.has(modelId) ? 120_000 : 90_000
    );
  }

  wrap(provider: Provider): Provider {
    // Every call must still go through Session's request accounting.
    return async (
      packet,
      signal,
      correction,
      agent,
      onText,
      ai = defaultAI,
      reserved,
      capture
    ) => {
      try {
        return await provider(
          packet,
          signal,
          correction,
          agent,
          onText,
          { ...ai, timeoutMs: this.deadline(agent?.modelId, ai.timeoutMs) },
          reserved,
          capture
        );
      } catch (error) {
        if (agent?.modelId && error instanceof ModelTimeout)
          this.slow.add(agent.modelId);
        throw error;
      }
    };
  }
}
