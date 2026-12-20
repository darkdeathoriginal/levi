export const dynamic = 'force-dynamic';

/** Prints what a test asks for: ?text=…, with &error to use the error output, &throw to fail, &times=3 to repeat. */
export async function GET(request) {
  const query = new URL(request.url).searchParams;
  const text = query.get('text') ?? '';
  if (query.has('throw')) throw new Error(text);
  const times = Number(query.get('times') ?? 1);
  for (let i = 1; i <= times; i++) (query.has('error') ? console.error : console.log)(times > 1 ? `${text} ${i}.` : text);
  return new Response('printed');
}
