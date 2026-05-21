const queues = new Map<string, Promise<unknown>>();

export async function withFileQueue<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
  const previous = queues.get(filePath) ?? Promise.resolve();
  const current = previous.then(operation, operation);
  queues.set(filePath, current.catch(() => undefined));
  try {
    return await current;
  } finally {
    if (queues.get(filePath) === current) queues.delete(filePath);
  }
}
