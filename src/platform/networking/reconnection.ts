export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  factor?: number;
}

/** Delay before retry number `attempt` (0-based): base · factor^attempt, capped at maxMs. */
export function backoffDelay(attempt: number, options: BackoffOptions): number {
  const factor = options.factor ?? 2;
  return Math.min(options.maxMs, options.baseMs * factor ** Math.max(0, attempt));
}

export interface RetryOptions extends BackoffOptions {
  /** Total number of tries, including the first one. */
  attempts: number;
  shouldRetry?: (error: unknown) => boolean;
  /** Abort between attempts. */
  isCancelled?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
}

export class RetryCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'RetryCancelledError';
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `task` until it succeeds, with bounded attempts and exponential backoff. */
export async function retryWithBackoff<T>(
  task: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  let lastError: unknown;
  for (let attempt = 0; attempt < options.attempts; attempt++) {
    if (options.isCancelled?.()) throw new RetryCancelledError();
    try {
      return await task(attempt);
    } catch (error) {
      lastError = error;
      if (options.shouldRetry && !options.shouldRetry(error)) break;
      if (attempt < options.attempts - 1) await sleep(backoffDelay(attempt, options));
    }
  }
  throw lastError;
}
