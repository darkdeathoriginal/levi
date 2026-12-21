/** Shown at once while a page is read, so that a click always has an effect. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="grid gap-4">
      <div className="skeleton h-7 w-48" />
      <div className="skeleton h-32" />
      <div className="skeleton h-64" />
    </div>
  );
}
