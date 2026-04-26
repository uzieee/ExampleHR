import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BalanceService } from '../balance/balance.service';
import { HcmHttpService } from '../hcm/hcm-http.service';
import { TimeOffRequestService } from './time-off-request.service';
import { TimeOffRequest } from './time-off-request.entity';

describe('TimeOffRequestService', () => {
  let service: TimeOffRequestService;
  let repo: {
    create: jest.Mock;
    save: jest.Mock;
    findOne: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let balance: { getCached: jest.Mock; setDaysRemaining: jest.Mock };
  let hcm: {
    submitTimeOff: jest.Mock;
    getBalance: jest.Mock;
    assertSubmitOk: jest.Mock;
  };

  beforeEach(async () => {
    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ sum: '0' }),
    };
    repo = {
      create: jest.fn((x: object) => ({ id: 'rid', ...x })),
      save: jest.fn(async (x: object) => x),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => qb),
    };
    balance = {
      getCached: jest.fn(),
      setDaysRemaining: jest.fn(),
    };
    hcm = {
      submitTimeOff: jest.fn(),
      getBalance: jest.fn(),
      assertSubmitOk: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TimeOffRequestService,
        {
          provide: getRepositoryToken(TimeOffRequest),
          useValue: repo as unknown as Repository<TimeOffRequest>,
        },
        { provide: BalanceService, useValue: balance },
        { provide: HcmHttpService, useValue: hcm },
      ],
    }).compile();

    service = module.get(TimeOffRequestService);
  });

  it('create rejects when startDate is after endDate', async () => {
    await expect(
      service.create({
        employeeId: 'e',
        locationId: 'l',
        startDate: '2026-02-01',
        endDate: '2026-01-01',
        requestedDays: 1,
      }),
    ).rejects.toThrow('startDate must be on or before endDate');
  });

  it('approve calls HCM and refreshes balance from HCM GET', async () => {
    balance.getCached.mockResolvedValue({
      id: 'b1',
      employeeId: 'e',
      locationId: 'l',
      daysRemaining: 5,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    repo.findOne.mockResolvedValue({
      id: 'r1',
      employeeId: 'e',
      locationId: 'l',
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      requestedDays: 2,
      status: 'pending',
      hcmTransactionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    hcm.submitTimeOff.mockResolvedValue({ ok: true, transactionId: 'tx-1' });
    hcm.getBalance.mockResolvedValue(3);

    const out = await service.approve('r1');

    expect(hcm.submitTimeOff).toHaveBeenCalledWith('e', 'l', 2);
    expect(hcm.getBalance).toHaveBeenCalledWith('e', 'l');
    expect(balance.setDaysRemaining).toHaveBeenCalledWith('e', 'l', 3);
    expect(hcm.assertSubmitOk).toHaveBeenCalled();
    expect(out.status).toBe('approved');
    expect(out.hcmTransactionId).toBe('tx-1');
  });
});
