export function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  console.error('fixture: crashing on purpose');
  process.exit(7);
}
