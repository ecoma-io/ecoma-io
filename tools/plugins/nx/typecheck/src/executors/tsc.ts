import type { ExecutorContext, PromiseExecutor, TaskGraph } from '@nx/devkit';
import { resolve } from 'node:path';
import { join, normalize, sep } from 'node:path/posix';
import type { Diagnostic, FormatDiagnosticsHost } from 'typescript';

// TaskResult mà batch runner tiêu thụ (misc-interfaces của Nx). @nx/devkit chỉ
// export TaskResult của life-cycle với shape khác, nên khai báo interface tối
// thiểu tương thích cấu trúc tại đây.
interface BatchTaskResult {
  success: boolean;
  terminalOutput: string;
  startTime?: number;
  endTime?: number;
}

/** Options target gửi xuống executor sau khi combineOptionsForExecutor. */
export interface TscOptions {
  /** Project root (workspace-relative). */
  cwd?: string;
  /** Tsconfig của project (cwd-relative). */
  tsConfig?: string;
}

interface TaskPlan {
  taskId: string;
  options: TscOptions;
  /** Đường dẫn tuyệt đối của tsconfig, truyền vào solution builder. */
  tsConfigPath: string;
  /** Project root (workspace-relative), dùng làm scope gán diagnostic theo file. */
  scope: string;
}

/**
 * Entry được đảm bảo tồn tại bởi invariant; throw để làm lộ invariant hỏng
 * thay vì dùng non-null assertion.
 * @returns Giá trị của key trong map; thiếu entry thì throw.
 */
function mustGet<K, V>(map: Map<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`Invariant violated: missing map entry for ${String(key)}`);
  }
  return value;
}

export function typecheckPlan(
  taskId: string,
  options: TscOptions,
  workspaceRoot: string,
): TaskPlan {
  const cwd = options.cwd ?? '.';
  return {
    taskId,
    options,
    tsConfigPath: resolve(
      workspaceRoot,
      cwd,
      options.tsConfig ?? 'tsconfig.json',
    ),
    scope: cwd,
  };
}

// Gán diagnostic cho task: diagnostic có file thì theo task sở hữu thư mục đó
// (tiền tố dài nhất khớp, đúng khi project lồng nhau), còn lại theo task được
// gắn lúc report (có giá trị khi build từng root); không gán được thì trả về
// trong `unassigned` để caller xử lý.
// TS trả về fileName với separator native (backslash trên Windows), còn prefix
// scope được dựng theo quy ước posix của Nx, nên quy cả hai về '/' trước khi so.
const toPosix = (path: string) => path.replace(/\\/g, '/');

export function groupDiagnosticsByScope<
  T extends { file?: { fileName?: string } },
>(
  tagged: readonly { taskId?: string; diagnostic: T }[],
  scopes: readonly { taskId: string; scope: string }[],
  workspaceRoot: string,
): { byTask: Map<string, T[]>; unassigned: T[] } {
  const prefixes = scopes
    .map((s) => ({
      ...s,
      prefix: normalize(join(toPosix(workspaceRoot), s.scope)),
    }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  const byTask = new Map<string, T[]>(scopes.map((s) => [s.taskId, []]));
  const unassigned: T[] = [];
  for (const { taskId, diagnostic } of tagged) {
    const fileName = diagnostic.file?.fileName;
    const posixFileName = fileName ? toPosix(fileName) : undefined;
    const match = posixFileName
      ? prefixes.find(
          (p) =>
            posixFileName === p.prefix ||
            posixFileName.startsWith(p.prefix + sep),
        )
      : undefined;
    const target = match ? match.taskId : taskId;
    const bucket = target !== undefined ? byTask.get(target) : undefined;
    if (bucket) {
      bucket.push(diagnostic);
    } else {
      unassigned.push(diagnostic);
    }
  }
  return { byTask, unassigned };
}

/**
 * Toàn bộ logic typecheck dùng chung cho executor đơn lẻ và batch: một
 * solution builder (`tsc -b`) build toàn bộ batch bằng một lệnh `build()`
 * duy nhất, nhanh hơn gọi `build(root)` từng project. Khi có lỗi
 * mới chạy lại từng root để lấy ExitStatus chính xác cho từng task; TS không
 * report lại diagnostic của project đã report, nên không bị trùng output.
 * @returns Kết quả theo taskId: success và terminalOutput.
 */
async function runTsc(
  plans: TaskPlan[],
  context: ExecutorContext,
): Promise<Record<string, BatchTaskResult>> {
  const ts = await import('typescript');
  const started = Date.now();

  // `taskId` chỉ có giá trị khi build từng root (phase 2); diagnostic của
  // build chung (phase 1) không gắn task.
  const tagged: { taskId?: string; diagnostic: Diagnostic }[] = [];
  let currentTaskId: string | undefined;
  const host = ts.createSolutionBuilderHost(
    ts.sys,
    ts.createEmitAndSemanticDiagnosticsBuilderProgram,
    (diagnostic) => {
      tagged.push({ taskId: currentTaskId, diagnostic });
    },
  );
  const builder = ts.createSolutionBuilder(
    host,
    plans.map((plan) => plan.tsConfigPath),
    {},
  );

  const success = (status: number | undefined) =>
    status === ts.ExitStatus.Success;

  const overall = plans.length === 0 ? ts.ExitStatus.Success : builder.build();
  const statusByTask = new Map<string, number>();
  if (!success(overall)) {
    for (const plan of plans) {
      currentTaskId = plan.taskId;
      statusByTask.set(plan.taskId, builder.build(plan.tsConfigPath));
    }
    currentTaskId = undefined;
  }

  // Đường dẫn in ra terminal tương đối với cwd của process; batch runner chạy
  // từ workspace root nên khớp đường dẫn workspace-relative.
  const formatHost = {
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
    getCanonicalFileName: (fileName: string) => fileName,
    getNewLine: () => ts.sys.newLine,
  } satisfies FormatDiagnosticsHost;
  const { byTask, unassigned } = groupDiagnosticsByScope(
    tagged,
    plans,
    context.root,
  );
  // Diagnostic không gắn được task (lỗi config không file khi build chung).
  // shortcut: gán cho task fail đầu tiên chưa có diagnostic: khi nhiều task
  // fail cùng lúc có thể gán nhầm nhánh hiển thị (fallback cuối `plans[0]`
  // còn có thể rơi vào task đang pass), nhưng success/failure luôn lấy từ
  // ExitStatus chính xác nên chỉ ảnh hưởng output.
  const fallbackTask =
    plans.find(
      (p) =>
        !success(statusByTask.get(p.taskId)) &&
        (byTask.get(p.taskId)?.length ?? 0) === 0,
    ) ?? plans[0];
  for (const diagnostic of unassigned) {
    if (fallbackTask === undefined) {
      throw new Error(
        'Invariant violated: no typecheck plans to assign diagnostics',
      );
    }
    mustGet(byTask, fallbackTask.taskId).push(diagnostic);
  }

  const outcome: Record<string, BatchTaskResult> = {};
  for (const plan of plans) {
    const diagnostics = byTask.get(plan.taskId) ?? [];
    const terminalOutput = diagnostics.length
      ? ts.formatDiagnosticsWithColorAndContext(diagnostics, formatHost)
      : '';
    outcome[plan.taskId] = {
      success: success(overall) ? true : success(statusByTask.get(plan.taskId)),
      terminalOutput,
      startTime: started,
      endTime: Date.now(),
    };
  }
  return outcome;
}

export const tscExecutor: PromiseExecutor<TscOptions> = async (
  options,
  context,
) => {
  const outcome = await runTsc(
    [typecheckPlan('typecheck', options, context.root)],
    context,
  );
  const typecheckResult = outcome.typecheck;
  if (typecheckResult === undefined) {
    throw new Error("Invariant violated: missing 'typecheck' entry in outcome");
  }
  if (typecheckResult.terminalOutput) {
    console.log(typecheckResult.terminalOutput);
  }
  return { success: typecheckResult.success };
};

// Trả async iterator thay vì record: worker chỉ gửi message CompleteTask
// từng task với iterator, và Nx chỉ in terminalOutput của task fail khi nhận
// được CompleteTask; record thuần thì output bị nuốt tới batch-end. Khai báo
// tham số tường minh để TS infer ra generator cụ thể, không phải union return
// của TaskGraphExecutor (làm consumer thành any).
export const tscBatchExecutor = async function* (
  taskGraph: TaskGraph,
  options: Record<string, TscOptions>,
  _overrides: TscOptions,
  context: ExecutorContext,
) {
  const plans = Object.values(taskGraph.tasks).map((task) =>
    typecheckPlan(task.id, options[task.id] ?? {}, context.root),
  );
  const outcome = await runTsc(plans, context);
  for (const [taskId, result] of Object.entries(outcome)) {
    yield { task: taskId, result };
  }
};
