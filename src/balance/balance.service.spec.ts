import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BalanceService } from './balance.service';
import { Balance } from './balance.entity';

describe('BalanceService', () => {
  let service: BalanceService;
  let repo: { upsert: jest.Mock };

  beforeEach(async () => {
    repo = { upsert: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalanceService,
        {
          provide: getRepositoryToken(Balance),
          useValue: repo as unknown as Repository<Balance>,
        },
      ],
    }).compile();

    service = module.get(BalanceService);
  });

  it('syncBatchFromHcm upserts each record', async () => {
    const n = await service.syncBatchFromHcm([
      { employeeId: 'a', locationId: 'b', daysRemaining: 5 },
      { employeeId: 'a', locationId: 'c', daysRemaining: 1 },
    ]);
    expect(n).toBe(2);
    expect(repo.upsert).toHaveBeenCalledTimes(2);
  });
});
