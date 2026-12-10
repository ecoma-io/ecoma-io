import type { Result } from '@workspace/business-primitives';

export interface Command {
  readonly kind: 'command';
}

export interface CommandHandler<C extends Command, R> {
  handle(command: C): Promise<Result<R>>;
}
