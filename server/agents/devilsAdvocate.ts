import {
  type EventPlan,
  type Issue,
  ReviewResultSchema,
  type TaskType,
} from '../../shared/schemas';
import { fnv1a } from '../../shared/text';
import { isActionable } from '../../shared/validators';
import type { StructuredLlm } from '../llm/client';
import { buildReviewPrompt, type PromptContext } from './prompts';

export interface ReviewOutcome {
  message: string;
  issues: Issue[];
  verdict: 'pass' | 'fail';
}

/**
 * Layer 2 review. The verdict is derived from the issues, never trusted from the model.
 * Ids are stable per (task type, normalised title) so a repeated finding keeps one id.
 */
export async function runReview(args: {
  llm: StructuredLlm;
  ctx: PromptContext;
  plan: EventPlan;
  layer1Issues: Issue[];
  round: number;
  taskIdFor: (type: TaskType) => string;
  signal: AbortSignal;
}): Promise<ReviewOutcome> {
  const prompt = buildReviewPrompt({
    ctx: args.ctx,
    plan: args.plan,
    layer1Issues: args.layer1Issues,
    round: args.round,
  });
  const result = await args.llm({
    agent: 'devils_advocate',
    schema: ReviewResultSchema,
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    maxOutputTokens: 1500,
    temperature: 0.3,
    signal: args.signal,
  });

  const seen = new Set<string>();
  const issues: Issue[] = [];
  for (const raw of result.issues) {
    const taskId = args.taskIdFor(raw.taskType);
    const issueId = `LLM:${taskId}:${fnv1a(`${raw.taskType}|${raw.title.toLowerCase()}`)}`;
    if (seen.has(issueId)) continue;
    seen.add(issueId);
    const issue: Issue = {
      issueId,
      checkId: 'LLM_REVIEW',
      source: 'llm',
      severity: raw.severity,
      taskType: raw.taskType,
      taskId,
      title: raw.title,
      detail: raw.detail,
    };
    if (raw.suggestion !== '') issue.suggestion = raw.suggestion;
    issues.push(issue);
  }
  return {
    message: result.agent_message,
    issues,
    verdict: issues.some(isActionable) ? 'fail' : 'pass',
  };
}
