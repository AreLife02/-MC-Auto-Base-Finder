const DEFAULT_RTP_DISCOVERY_INTERVAL_MS = 30000;

function createRtpDiscoveryLoop(options = {}) {
  if (typeof options.performHop !== 'function') throw new Error('An RTP hop operation is required.');
  const intervalMs = Math.max(5000, Math.min(Number(options.intervalMs) || DEFAULT_RTP_DISCOVERY_INTERVAL_MS, 5 * 60 * 1000));
  const schedule = options.setTimeout || setTimeout;
  const cancelTimer = options.clearTimeout || clearTimeout;
  let active = null;

  function waitForNextHop(task) {
    return new Promise(resolve => {
      if (task.cancelled) {
        resolve(false);
        return;
      }
      let settled = false;
      let timer;
      const finish = continueLoop => {
        if (settled) return;
        settled = true;
        if (timer !== undefined && timer !== null) {
          try { cancelTimer(timer); } catch {}
        }
        task.cancelWait = null;
        resolve(Boolean(continueLoop) && !task.cancelled);
      };
      timer = schedule(() => finish(true), intervalMs);
      task.cancelWait = () => finish(false);
    });
  }

  function cancelTask(task) {
    if (!task || active !== task || task.cancelled) return false;
    task.cancelled = true;
    if (task.cancelWait) task.cancelWait();
    return true;
  }

  function start() {
    if (active) return { started: false, firstHop: active.firstHop, done: active.done };

    let resolveFirst;
    let rejectFirst;
    let firstSettled = false;
    const firstHop = new Promise((resolve, reject) => {
      resolveFirst = resolve;
      rejectFirst = reject;
    });
    const task = { cancelled: false, cancelWait: null, hops: 0, firstHop, done: null };
    active = task;

    const done = (async () => {
      try {
        while (!task.cancelled) {
          const result = await options.performHop(task);
          if (task.cancelled) break;
          task.hops += 1;
          if (!firstSettled) {
            firstSettled = true;
            resolveFirst(result);
          }
          if (typeof options.onHop === 'function') options.onHop(result, task.hops);
          if (!await waitForNextHop(task)) break;
        }
        if (!firstSettled) {
          firstSettled = true;
          rejectFirst(new Error('RTP discovery cancelled before the first teleport completed.'));
        }
        return task.hops;
      } catch (error) {
        if (!firstSettled) {
          firstSettled = true;
          rejectFirst(error);
        }
        if (!task.cancelled && typeof options.onError === 'function') options.onError(error, task.hops);
        if (task.cancelled) return task.hops;
        throw error;
      } finally {
        if (active === task) active = null;
        if (typeof options.onStop === 'function') options.onStop(task);
      }
    })();
    task.done = done;
    done.catch(() => {});
    return { started: true, firstHop, done };
  }

  return {
    start,
    cancel: () => cancelTask(active),
    isRunning: () => Boolean(active),
    getHopCount: () => active ? active.hops : 0
  };
}

module.exports = { DEFAULT_RTP_DISCOVERY_INTERVAL_MS, createRtpDiscoveryLoop };
