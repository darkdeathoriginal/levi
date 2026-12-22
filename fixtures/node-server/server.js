import { readFileSync } from 'node:fs';
import http from 'node:http';
import { WebSocketServer } from 'ws';

const read = (name) => readFileSync(`dist/${name}.txt`, 'utf8');
const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end(
    JSON.stringify({
      label: read('label'),
      prepared: read('prepared'),
      mode: process.env.MODE,
      greeting: process.env.GREETING,
      // Process 1 passes on the signal to stop, but only to its own child.
      getsSignals: process.ppid === 1,
    }),
  );
});
new WebSocketServer({ server }).on('connection', (socket) => socket.send('hello over a socket'));
server.listen(process.env.PORT);
