import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { startHcmMock } from './hcm-mock.server';

describe('TimeOffService (e2e)', () => {
  let app: import('@nestjs/common').INestApplication;
  let hcm: Awaited<ReturnType<typeof startHcmMock>>;
  let dataSource: DataSource;

  beforeAll(async () => {
    hcm = await startHcmMock([]);
    process.env.HCM_BASE_URL = hcm.baseUrl;
    process.env.DATABASE_PATH = ':memory:';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await request(hcm.server)
      .post('/__test/reset')
      .send({
        records: [
          { employeeId: 'e1', locationId: 'l1', daysRemaining: 10 },
          { employeeId: 'e2', locationId: 'l1', daysRemaining: 3 },
        ],
      })
      .expect(200);
    await dataSource.query('DELETE FROM time_off_requests');
    await dataSource.query('DELETE FROM balances');
  });

  afterAll(async () => {
    await app.close();
    await hcm.stop();
  });

  it('/health (GET) should return ok', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('batch sync then cached GET returns stored balance', async () => {
    await request(app.getHttpServer())
      .post('/integrations/hcm/balances/batch')
      .send({
        records: [{ employeeId: 'e1', locationId: 'l1', daysRemaining: 10 }],
      })
      .expect(201)
      .expect((res) => {
        expect(res.body.applied).toBe(1);
      });

    await request(app.getHttpServer())
      .get('/employees/e1/balances')
      .query({ locationId: 'l1' })
      .expect(200)
      .expect((res) => {
        expect(res.body.daysRemaining).toBe(10);
      });
  });

  it('POST /employees/:id/balances/refresh pulls authoritative value from HCM', async () => {
    await request(hcm.server)
      .post('/__test/set-balance')
      .send({ employeeId: 'e1', locationId: 'l1', daysRemaining: 7 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/employees/e1/balances/refresh')
      .query({ locationId: 'l1' })
      .expect(201)
      .expect((res) => {
        expect(res.body.daysRemaining).toBe(7);
        expect(res.body.source).toBe('hcm_realtime');
      });
  });

  it('creates pending request and blocks over-committed pending totals', async () => {
    await request(app.getHttpServer())
      .post('/integrations/hcm/balances/batch')
      .send({
        records: [{ employeeId: 'e1', locationId: 'l1', daysRemaining: 10 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e1',
        locationId: 'l1',
        startDate: '2026-01-10',
        endDate: '2026-01-12',
        requestedDays: 6,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e1',
        locationId: 'l1',
        startDate: '2026-02-01',
        endDate: '2026-02-03',
        requestedDays: 6,
      })
      .expect(400);
  });

  it('approve files in HCM, updates local cache from HCM GET, and stores transaction id', async () => {
    await request(hcm.server)
      .post('/__test/set-balance')
      .send({ employeeId: 'e1', locationId: 'l1', daysRemaining: 10 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/integrations/hcm/balances/batch')
      .send({
        records: [{ employeeId: 'e1', locationId: 'l1', daysRemaining: 10 }],
      })
      .expect(201);

    const created = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e1',
        locationId: 'l1',
        startDate: '2026-03-01',
        endDate: '2026-03-02',
        requestedDays: 2,
      })
      .expect(201);

    const id = created.body.id as string;

    const approved = await request(app.getHttpServer())
      .patch(`/time-off/requests/${id}/approve`)
      .expect(200);

    expect(approved.body.status).toBe('approved');
    expect(approved.body.hcmTransactionId).toMatch(/^hcm-tx-/);

    await request(app.getHttpServer())
      .get('/employees/e1/balances')
      .query({ locationId: 'l1' })
      .expect(200)
      .expect((res) => {
        expect(res.body.daysRemaining).toBe(8);
      });
  });

  it('returns 422 when HCM rejects filing even if local cache was optimistic', async () => {
    await request(hcm.server)
      .post('/__test/set-balance')
      .send({ employeeId: 'e2', locationId: 'l1', daysRemaining: 1 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/integrations/hcm/balances/batch')
      .send({
        records: [{ employeeId: 'e2', locationId: 'l1', daysRemaining: 10 }],
      })
      .expect(201);

    const created = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e2',
        locationId: 'l1',
        startDate: '2026-04-01',
        endDate: '2026-04-02',
        requestedDays: 2,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/time-off/requests/${created.body.id}/approve`)
      .expect(422);
  });

  it('reject and cancel only work from pending', async () => {
    await request(app.getHttpServer())
      .post('/integrations/hcm/balances/batch')
      .send({
        records: [{ employeeId: 'e1', locationId: 'l1', daysRemaining: 10 }],
      })
      .expect(201);

    const r1 = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e1',
        locationId: 'l1',
        startDate: '2026-05-01',
        endDate: '2026-05-02',
        requestedDays: 1,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/time-off/requests/${r1.body.id}/reject`)
      .expect(200)
      .expect((res) => {
        expect(res.body.status).toBe('rejected');
      });

    const r2 = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({
        employeeId: 'e1',
        locationId: 'l1',
        startDate: '2026-06-01',
        endDate: '2026-06-02',
        requestedDays: 1,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/time-off/requests/${r2.body.id}/cancel`)
      .expect(200)
      .expect((res) => {
        expect(res.body.status).toBe('cancelled');
      });
  });
});
