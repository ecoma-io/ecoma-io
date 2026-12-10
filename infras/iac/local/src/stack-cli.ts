export type StackSubcommand = 'up' | 'destroy' | 'refresh';

const isStackSubcommand = (
  value: string | undefined,
): value is StackSubcommand =>
  value === 'up' || value === 'destroy' || value === 'refresh';

export const stackSubcommand = (args: readonly string[]): StackSubcommand => {
  const [subcommand] = args;
  if (!isStackSubcommand(subcommand)) {
    throw new Error(
      `usage: tsx scripts/stack.ts <up|destroy|refresh>, got ${String(subcommand)}`,
    );
  }
  return subcommand;
};

export const requirePreviewImageId = (
  content: string,
  iidPath: string,
): string => {
  const imageId = content.trim();
  if (!imageId) {
    throw new Error(
      `empty ${iidPath}; re-run nx build preview-container first`,
    );
  }
  return imageId;
};
