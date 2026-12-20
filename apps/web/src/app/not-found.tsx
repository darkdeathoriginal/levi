import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm px-4 py-24 text-center">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-muted">It may have been deleted.</p>
      <p className="mt-4">
        <Link href="/" className="link">
          All projects
        </Link>
      </p>
    </main>
  );
}
