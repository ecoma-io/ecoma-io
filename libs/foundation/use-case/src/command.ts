import type { Result } from '@workspace/domain-model';

export interface Command {
  readonly kind: 'command';
}

export interface CommandHandler<C extends Command, R> {
  handle(command: C): Promise<Result<R>>;
}
