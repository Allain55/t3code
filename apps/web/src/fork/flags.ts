/**
 * What this fork changes about how upstream's own screens behave. test/forkFlagsOff.setup.ts turns
 * these off, so upstream's tests run unedited; a fork test turns on what it needs.
 */
export const forkFlags = {
  /** The sidebar lists Active threads oldest first, so a new thread lands at the bottom. */
  activeNewestLast: true,
};
