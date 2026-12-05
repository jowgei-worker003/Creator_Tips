import http, { type IncomingMessage, type ServerResponse } from 'node:http';

function parseCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

const PORT = Number(parseCliArg('--port') || process.env.PORT || 3000);
const HOST = parseCliArg('--host') || process.env.HOST || '0.0.0.0';

type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

let readyApp: RequestHandler | null = null;
let appPromise: Promise<RequestHandler> | null = null;

function ensureAppLoaded(): Promise<RequestHandler> {
  if (!appPromise) {
    appPromise = import('./src/server/app.ts')
      .then((mod) => {
        const expressApp = mod.getExpressApp();
        readyApp = expressApp as unknown as RequestHandler;
        return readyApp;
      })
      .catch((err) => {
        const loadError = err instanceof Error ? err : new Error(String(err));
        console.error('Failed to initialize Gratilo application:', loadError);
        throw loadError;
      });
  }
  return appPromise;
}

const httpServer = http.createServer((req, res) => {
  if (readyApp) {
    readyApp(req, res);
    return;
  }

  // Answer health probes immediately even while the full app module graph warms up
  if (req.url === '/api/health') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ status: 'ok', service: 'gratilo' }));
    return;
  }

  ensureAppLoaded()
    .then((handler) => {
      handler(req, res);
    })
    .catch(() => {
      if (!res.headersSent) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: 'Server is initializing or encountered a startup error.',
          })
        );
      }
    });
});

httpServer.on('error', (err) => {
  console.error(`HTTP server error on ${HOST}:${PORT}:`, err);
});

httpServer.listen(PORT, HOST, () => {
  console.log(`Gratilo server running on http://${HOST}:${PORT}`);
  // Begin loading the Express + Vite + Drizzle module graph immediately after port bind
  setImmediate(() => {
    void ensureAppLoaded().catch(() => undefined);
  });
});

const gracefulShutdown = () => {
  httpServer.close(() => process.exit(0));
};
process.once('SIGTERM', gracefulShutdown);
process.once('SIGINT', gracefulShutdown);
