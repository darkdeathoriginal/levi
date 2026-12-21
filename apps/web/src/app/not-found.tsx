import Link from 'next/link';
import { Mark } from '../components/mark.tsx';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm px-4 py-24 text-center">
      <Mark className="mx-auto mb-4 size-12" />
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-muted">Not a speck of dust here. It may have been deleted, or the address is wrong.</p>
      <p className="mt-4">
        <Link href="/" className="link">
          All projects
        </Link>
      </p>
    </main>
  );
}
