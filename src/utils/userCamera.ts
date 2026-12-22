/**
 * When the user last moved the camera themselves (drag, wheel, a view button, a double middle click). The framing that
 * follows a file load starts a moment after the load; it must not override a move the user made in the meantime.
 */
let last = 0;
export const markUserCamera = () => {
  last = performance.now();
};
export const userMovedCameraSince = (t: number) => last > t;

/** Whether the framing issued after a load that began at `loadStartedAt` may still move the camera. */
export const autoFrameAllowed = (loadStartedAt: number) => !userMovedCameraSince(loadStartedAt);
