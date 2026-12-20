export const dynamic = 'force-dynamic';

export async function GET(request) {
  const wait = Number(new URL(request.url).searchParams.get('wait') ?? 0);
  await new Promise((resolve) => setTimeout(resolve, wait));
  return Response.json({ version: process.env.VERSION ?? null });
}
