// Kiểu dữ liệu dùng chung cho lớp tương thích Claude Code hooks.
// Giữ nguyên định dạng hook của Claude Code để có thể dùng lại `.claude/settings.json`.

export type HookHandlerType = 'command' | 'http' | 'prompt' | 'agent';

export interface CommandHandler {
  type: 'command';
  command: string;
  // Mặc định 600 giây, giống Claude Code
  timeout?: number;
  // Giống Claude Code: "block" biến timeout/lỗi khởi động thành block thay vì error
  onFailure?: 'block';
}

export interface HttpHandler {
  type: 'http';
  url: string;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface PromptHandler {
  type: 'prompt';
  prompt: string;
  timeout?: number;
}

export interface AgentHandler {
  type: 'agent';
  prompt: string;
  timeout?: number;
}

export type HookHandler =
  CommandHandler | HttpHandler | PromptHandler | AgentHandler;

export type ClaudeHookEventName =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostToolUseFailure'
  | 'SessionStart'
  | 'SessionEnd'
  | 'Stop'
  | 'UserPromptSubmit'
  | 'Notification'
  | 'PreCompact'
  // Các event bên dưới không có điểm bắt tương ứng trong OpenCode
  | 'PermissionRequest'
  | 'SubagentStart'
  | 'SubagentStop'
  | 'TeammateIdle'
  | 'TaskCompleted'
  | 'ConfigChange'
  | 'WorktreeCreate'
  | 'WorktreeRemove'
  | 'InstructionsLoaded';

export interface HookMatcher {
  matcher?: string;
  hooks: HookHandler[];
}

export type HooksConfig = Partial<Record<ClaudeHookEventName, HookMatcher[]>>;

export interface ClaudeSettings {
  hooks?: HooksConfig;
  disableAllHooks?: boolean;
}

// JSON gửi vào stdin của command handler (hoặc body của HTTP handler)
export interface HookInput {
  session_id: string;
  cwd: string;
  hook_event_name: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

export interface HookSpecificOutput {
  permissionDecision?: 'allow' | 'deny' | 'ask';
  permissionDecisionReason?: string;
  updatedInput?: Record<string, unknown>;
  additionalContext?: string;
}

export interface HookOutput {
  continue?: boolean;
  stopReason?: string;
  decision?: 'block';
  reason?: string;
  hookSpecificOutput?: HookSpecificOutput;
  ok?: boolean;
}

export type HookResultAction = 'allow' | 'block' | 'error' | 'skip';

export interface HookResult {
  action: HookResultAction;
  reason?: string;
  updatedInput?: Record<string, unknown>;
  additionalContext?: string;
}

export interface HookToolTextContent {
  type: 'text';
  text: string;
}

export interface HookToolFileContent {
  type: 'file';
  uri: string;
}

export type HookToolContent = HookToolTextContent | HookToolFileContent;

export interface HookToolResult {
  content?: string | ReadonlyArray<HookToolContent>;
}

export interface HookToolError {
  message: string;
}

export type ToolFeedbackEvent =
  | { status: 'completed'; result: HookToolResult }
  | { status: 'error'; error: HookToolError };
