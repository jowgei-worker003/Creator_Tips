import type { IncomingMessage, ServerResponse } from 'node:http';
import { getExpressApp } from '../src/server/app.ts';

const app = getExpressApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return (app as unknown as (req: IncomingMessage, res: ServerResponse) => void)(req, res);
}
