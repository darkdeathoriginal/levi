export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <main>
      <p id="rendered">rendered at {Date.now()}</p>
      <p id="public">public: {process.env.NEXT_PUBLIC_LABEL}</p>
      <p id="runtime">runtime: {process.env.GREETING}</p>
    </main>
  );
}
