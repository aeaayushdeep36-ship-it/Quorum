import { type TaskGraph, TaskGraphSchema } from '../../shared/schemas';
import { defaultTaskGraph } from '../../shared/taskGraph';
import { AgentOutputError, LlmBudgetError, LlmUpstreamError } from '../errors';
import type { StructuredLlm } from '../llm/client';
import { buildMastermindPrompt, type PromptContext } from './prompts';

export interface MastermindResult {
  graph: TaskGraph;
  /** True when the model failed and the built-in graph was used instead. */
  usedDefault: boolean;
}

export async function runMastermind(
  llm: StructuredLlm,
  ctx: PromptContext,
  signal: AbortSignal,
): Promise<MastermindResult> {
  const prompt = buildMastermindPrompt(ctx);
  try {
    const graph = await llm({
      agent: 'mastermind',
      schema: TaskGraphSchema,
      systemPrompt: prompt.system,
      userPrompt: prompt.user,
      maxOutputTokens: 1200,
      temperature: 0.3,
      signal,
    });
    return { graph, usedDefault: false };
  } catch (err) {
    // Only recoverable provider/format failures fall back; aborts propagate to the orchestrator.
    if (
      err instanceof AgentOutputError ||
      err instanceof LlmUpstreamError ||
      err instanceof LlmBudgetError
    ) {
      return {
        graph: {
          agent_message:
            "I couldn't draft a custom task graph, so I'm using the standard plan: budget and schedule first, then the checklist.",
          tasks: defaultTaskGraph(),
        },
        usedDefault: true,
      };
    }
    throw err;
  }
}
