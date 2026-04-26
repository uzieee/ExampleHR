import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Balance } from './balance.entity';
import { BalanceRecordDto } from './dto/batch-sync-balances.dto';

@Injectable()
export class BalanceService {
  constructor(
    @InjectRepository(Balance)
    private readonly balanceRepo: Repository<Balance>,
  ) {}

  async syncBatchFromHcm(records: BalanceRecordDto[]): Promise<number> {
    let count = 0;
    for (const r of records) {
      await this.balanceRepo.upsert(
        {
          employeeId: r.employeeId,
          locationId: r.locationId,
          daysRemaining: r.daysRemaining,
        },
        ['employeeId', 'locationId'],
      );
      count++;
    }
    return count;
  }

  async getCached(employeeId: string, locationId: string): Promise<Balance> {
    const row = await this.balanceRepo.findOne({
      where: { employeeId, locationId },
    });
    if (!row) {
      throw new NotFoundException(
        `No cached balance for employee ${employeeId} at location ${locationId}. Run HCM batch sync first.`,
      );
    }
    return row;
  }

  /**
   * Defensive check before calling HCM: local cache must show enough balance.
   * This does not replace HCM validation; it prevents obviously bad traffic.
   */
  async assertSufficientCachedBalance(
    employeeId: string,
    locationId: string,
    requestedDays: number,
  ): Promise<Balance> {
    const b = await this.getCached(employeeId, locationId);
    if (b.daysRemaining + 1e-9 < requestedDays) {
      throw new BadRequestException(
        `Insufficient cached balance: need ${requestedDays}, have ${b.daysRemaining}`,
      );
    }
    return b;
  }

  async setDaysRemaining(
    employeeId: string,
    locationId: string,
    daysRemaining: number,
  ): Promise<void> {
    await this.balanceRepo.update(
      { employeeId, locationId },
      { daysRemaining },
    );
  }

  async refreshFromHcmValue(
    employeeId: string,
    locationId: string,
    daysRemaining: number,
  ): Promise<Balance> {
    const existing = await this.balanceRepo.findOne({
      where: { employeeId, locationId },
    });
    if (existing) {
      existing.daysRemaining = daysRemaining;
      return this.balanceRepo.save(existing);
    }
    return this.balanceRepo.save(
      this.balanceRepo.create({
        employeeId,
        locationId,
        daysRemaining,
      }),
    );
  }
}
