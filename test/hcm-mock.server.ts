import * as express from 'express';
import { Server } from 'http';

export type HcmMockSeed = {
  employeeId: string;
  locationId: string;
  daysRemaining: number;
};

/**
 * Minimal mock of an HCM: realtime GET balance and POST time-off filing.
 * Used by the automated test suite to simulate anniversary refreshes, rejects, etc.
 */
export async function startHcmMock(
  seed: HcmMockSeed[] = [],
): Promise<{ baseUrl: string; server: Server; stop: () => Promise<void> }> {
  const balances = new Map<string, number>();
  const key = (e: string, l: string) => `${e}|${l}`;
  const applySeed = (rows: HcmMockSeed[]) => {
    for (const s of rows) {
      balances.set(key(s.employeeId, s.locationId), s.daysRemaining);
    }
  };
  applySeed(seed);

  let tx = 0;
  const app = express();
  app.use(express.json());

  app.get(
    '/balances/:employeeId/:locationId',
    (req: express.Request, res: express.Response) => {
      const k = key(
        String(req.params.employeeId),
        String(req.params.locationId),
      );
      if (!balances.has(k)) {
        return res
          .status(404)
          .json({ message: 'Unknown employee/location in HCM' });
      }
      return res.json({ daysRemaining: balances.get(k) });
    },
  );

  app.post('/time-off', (req: express.Request, res: express.Response) => {
    const { employeeId, locationId, requestedDays } = req.body ?? {};
    if (!employeeId || !locationId || requestedDays == null) {
      return res
        .status(400)
        .json({ message: 'employeeId, locationId, requestedDays required' });
    }
    const k = key(employeeId, locationId);
    const current = balances.get(k);
    if (current == null) {
      return res
        .status(400)
        .json({ message: 'Unknown employee/location in HCM' });
    }
    if (current + 1e-9 < Number(requestedDays)) {
      return res.status(422).json({ message: 'Insufficient balance in HCM' });
    }
    balances.set(k, current - Number(requestedDays));
    tx += 1;
    return res.json({ transactionId: `hcm-tx-${tx}` });
  });

  /** Replace all mock balances (used between e2e cases for isolation). */
  app.post('/__test/reset', (req: express.Request, res: express.Response) => {
    balances.clear();
    tx = 0;
    const rows = (req.body?.records ?? []) as HcmMockSeed[];
    applySeed(rows);
    return res.json({ ok: true });
  });

  /** Test helper: simulate HCM-side refresh (e.g. work anniversary) without going through batch import to ExampleHR. */
  app.post(
    '/__test/set-balance',
    (req: express.Request, res: express.Response) => {
      const { employeeId, locationId, daysRemaining } = req.body ?? {};
      if (!employeeId || !locationId || daysRemaining == null) {
        return res.status(400).json({ message: 'invalid' });
      }
      balances.set(key(employeeId, locationId), Number(daysRemaining));
      return res.json({ ok: true });
    },
  );

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Could not bind mock HCM server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    server,
    stop: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
