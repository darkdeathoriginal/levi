/** The body of a request, or undefined if it is longer than allowed. It counts while it reads, because the length in the header may be missing. */
export async function readBody(request: Request, maxBytes: number): Promise<Buffer<ArrayBuffer> | undefined> {
  if (Number(request.headers.get('content-length')) > maxBytes) return undefined;
  const parts: Uint8Array[] = [];
  let bytes = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    bytes += next.value.length;
    if (bytes > maxBytes) {
      await reader!.cancel();
      return undefined;
    }
    parts.push(next.value);
  }
  return Buffer.concat(parts);
}
