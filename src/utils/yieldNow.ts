/**
 * Gives the main thread back for one task, without being slowed down in a background tab.
 * setTimeout(0) is clamped to 1 s (and later to 1 per minute) in hidden tabs, and requestAnimationFrame does not run
 * there at all: a multi-file load that yielded that way crawled or stood still until the tab was focused again.
 * A MessageChannel message is a normal task that browsers do not throttle.
 */
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const waiting: Array<() => void> = [];
if (channel) {
  channel.port1.onmessage = () => {
    const next = waiting.shift();
    if (next) next();
  };
}

export function yieldNow(): Promise<void> {
  if (!channel) return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(0);
  });
}

/** Lets the browser paint (progress bars) when the tab is visible; never waits for a frame in a hidden tab. */
export function yieldForPaint(): Promise<void> {
  if (typeof document === 'undefined' || document.hidden || typeof requestAnimationFrame === 'undefined') return yieldNow();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      void yieldNow().then(resolve);
    };
    requestAnimationFrame(finish);
    // the tab can be hidden between the request and the frame: do not wait for a frame that will never come
    window.setTimeout(finish, 250);
  });
}
