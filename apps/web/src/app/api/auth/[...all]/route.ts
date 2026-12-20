import { server } from '../../../../lib/server.ts';

const handle = async (request: Request) => (await server().auth()).handler(request);
export { handle as GET, handle as POST };
