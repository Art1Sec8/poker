import { createServer } from 'http';
import next from 'next';
import { Server } from 'socket.io';
import { setupSocketHandlers } from './src/server/socket-events';

const dev = process.env.NODE_ENV !== 'production';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    handle(req, res);
  });

  const io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    transports: ['websocket', 'polling'],
    // Be patient before declaring a client gone — a backgrounded tab or phone
    // that briefly stops sending heartbeats shouldn't be dropped mid-hand.
    pingInterval: 25000,
    pingTimeout: 60000,
    // Recover the session (same socket id, replay missed events) when a client
    // briefly drops — e.g. a backgrounded tab or a flaky network — so players
    // aren't folded out of a hand for a momentary disconnect.
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: true,
    },
  });

  setupSocketHandlers(io);

  // HOST limits which addresses the server listens on, as a comma-separated
  // list (for example "127.0.0.1,192.168.1.107"). Without it the server takes
  // the port on every address, which fails to start when something else, such
  // as Tailscale serve, already holds that port on one of them.
  const hosts = (process.env.HOST ?? '').split(',').map(h => h.trim()).filter(Boolean);
  const ready = (host: string) => () => console.log(`> Poker server ready on http://${host}:${port}`);

  if (hosts.length === 0) {
    httpServer.listen(port, ready('localhost'));
  } else {
    httpServer.listen(port, hosts[0], ready(hosts[0]));
    for (const host of hosts.slice(1)) {
      const extra = createServer((req, res) => { handle(req, res); });
      io.attach(extra);
      extra.listen(port, host, ready(host));
    }
  }
  console.log(`> Mode: ${dev ? 'development' : 'production'}`);
});
