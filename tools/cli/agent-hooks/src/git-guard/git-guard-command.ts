/**
 * Subcommand `git-guard`: hook PreToolUse của agent (Claude Code, OpenCode)
 * chặn lệnh git mutation không tuân thủ chính sách, xem
 * `docs/git-mutation-enforcement-plan.md`.
 *
 * Đọc payload JSON từ stdin, lấy `tool_input.command`, parse bằng
 * tree-sitter-bash và đánh giá policy. Exit code: 0 = cho phép; 2 = chặn
 * (stderr mang lý do); 1 = lỗi hệ thống (không parse được payload, fail
 * closed qua fallback pre-filter).
 *
 * Hai tầng fail-closed:
 * - Policy doubt (syntax hỏng, construct opaque, payload thiếu command):
 *   BLOCK trực tiếp.
 * - Infrastructure failure (parser init fail, crash): fallback pre-filter
 *   regex rẻ: dòng có `git` + token mutation ⇒ BLOCK, còn lại cho qua để
 *   không brick workflow; warning ghi stderr.
 */

import { defineCommand } from 'citty';

import { parseBash } from './bash-parser.ts';
import { evaluateCommands } from './policy.ts';
import { readHookPayload } from '../stdin.ts';

const FALLBACK_MUTATION =
  /\bgit\b[^|;&]*\b(commit|push|commit-tree|update-ref|replace)\b/u;

export async function evaluatePayload(payload: {
  tool_input?: Record<string, unknown> | null;
}): Promise<{ action: 'allow' } | { action: 'block'; reason: string }> {
  const command = payload.tool_input?.command;
  if (typeof command !== 'string' || command.trim() === '') {
    return {
      action: 'block',
      reason:
        'git-guard: shell tool payload has no command to inspect (fail closed)',
    };
  }

  let outcome;
  try {
    outcome = await parseBash(command);
  } catch (error) {
    return fallbackVerdict(
      command,
      `parser crashed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (outcome.status === 'error') {
    return {
      action: 'block',
      reason: `git-guard: unparseable command — ${outcome.reason} (fail closed)`,
    };
  }
  if (outcome.status === 'opaque') {
    return {
      action: 'block',
      reason: `git-guard: command uses a construct that cannot be verified — ${outcome.reason} (fail closed)`,
    };
  }

  const verdict = evaluateCommands(outcome.commands);
  if (verdict.verdict === 'block') {
    return { action: 'block', reason: `git-guard: ${verdict.reason}` };
  }
  return { action: 'allow' };
}

/**
 * Verdict khi hạ tầng parse thất bại: regex pre-filter rẻ giữ cửa với git
 * mutation, còn lại cho qua để không brick workflow vì lỗi tool.
 * @returns Verdict fallback.
 */
export function fallbackVerdict(
  command: string,
  cause: string,
): { action: 'allow' } | { action: 'block'; reason: string } {
  console.error(
    `git-guard: WARNING parse infrastructure failed (${cause}); using fallback pre-filter`,
  );
  if (FALLBACK_MUTATION.test(command)) {
    return {
      action: 'block',
      reason:
        'git-guard: git mutation detected by fallback pre-filter after parser failure (fail closed)',
    };
  }
  return { action: 'allow' };
}

export default defineCommand({
  meta: {
    name: 'git-guard',
    description:
      'Enforce standalone, verified git commit/push commands (PreToolUse hook)',
  },
  args: {},
  async run() {
    const payload = readHookPayload();
    const result = await evaluatePayload(payload);

    if (result.action === 'block') {
      console.error(result.reason);
      process.exitCode = 2;
      return;
    }
    process.exitCode = 0;
  },
});
