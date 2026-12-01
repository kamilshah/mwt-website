/** Marks content that is not yet confirmed (deferred or awaiting sign-off). */
export default function Tbd({ children = 'To be confirmed' }: { children?: string }) {
  return <span className="tbd">[{children}]</span>;
}
