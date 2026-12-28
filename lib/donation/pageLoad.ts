// T-105 (#197): the site moves between pages without loading them afresh, and the browser then keeps the security policy
// of the page it loaded first. The basket has its own policy (public/_headers), so it needs a load of its own.

const withoutSlash = (path: string) => path.replace(/\/+$/, '');

/** Whether the browser loaded this address itself, rather than moving here from another page of the site. */
export function loadedHere(): boolean {
  const [entry] = performance.getEntriesByType('navigation');
  return !entry || withoutSlash(new URL(entry.name).pathname) === withoutSlash(window.location.pathname);
}

export const currentPath = () => withoutSlash(window.location.pathname);

export const reloadPage = () => window.location.reload();
