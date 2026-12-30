// The way from localApi to the host's browser (hostBrowser.ts), without its imports: they load the
// connection catalog, which most of localApi's users do without.

let opener: ((url: string) => Promise<boolean>) | null = null;
const keptHere = new Set<string>();

export function setHostBrowserOpener(next: typeof opener): void {
  opener = next;
}

/** The next open of `url` stays in this browser: a web sign-in can return to this app's address. */
export function keepInThisBrowser(url: string): void {
  if (opener !== null) keptHere.add(url);
}

/** Opens a web link in the default browser from an app window. False when it has to open a tab. */
export async function openWebUrlOnHost(url: string): Promise<boolean> {
  if (keptHere.delete(url) || opener === null) return false;
  return opener(url);
}
