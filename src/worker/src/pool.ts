/**
 * Runs `count` tasks on a fixed number of slots and hands the results over in task order,
 * so parallel execution does not change the order in which results are recorded.
 */
export async function orderedPool<T>(count: number, slots: number, task: (index: number, slot: number) => Promise<T>, deliver: (result: T) => void): Promise<void> {
  const finished = new Map<number, T>();
  let next = 0, delivered = 0, failed = false;
  const work = async (slot: number) => {
    while (next < count && !failed) {
      const index = next++;
      try { finished.set(index, await task(index, slot)); } catch (error) { failed = true; throw error; }
      for (; finished.has(delivered); delivered++) { deliver(finished.get(delivered)!); finished.delete(delivered); }
    }
  };
  const outcomes = await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(slots, count)) }, (_, slot) => work(slot)));
  const failure = outcomes.find(o => o.status === 'rejected');
  if (failure) throw failure.reason;
}
