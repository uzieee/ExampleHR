import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BalanceService } from '../balance/balance.service';
import { HcmHttpService } from '../hcm/hcm-http.service';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto';
import {
  TimeOffRequest,
  TimeOffRequestStatus,
} from './time-off-request.entity';

@Injectable()
export class TimeOffRequestService {
  constructor(
    @InjectRepository(TimeOffRequest)
    private readonly repo: Repository<TimeOffRequest>,
    private readonly balanceService: BalanceService,
    private readonly hcm: HcmHttpService,
  ) {}

  private async sumPendingDaysReserved(
    employeeId: string,
    locationId: string,
    excludeRequestId?: string,
  ): Promise<number> {
    const qb = this.repo
      .createQueryBuilder('r')
      .select('COALESCE(SUM(r.requestedDays), 0)', 'sum')
      .where('r.employeeId = :employeeId', { employeeId })
      .andWhere('r.locationId = :locationId', { locationId })
      .andWhere('r.status = :status', { status: 'pending' });
    if (excludeRequestId) {
      qb.andWhere('r.id != :excludeId', { excludeId: excludeRequestId });
    }
    const raw = await qb.getRawOne<{ sum: string }>();
    return Number(raw?.sum ?? 0);
  }

  private async assertEffectiveBalance(
    employeeId: string,
    locationId: string,
    requestedDays: number,
    excludePendingRequestId?: string,
  ): Promise<void> {
    const balance = await this.balanceService.getCached(employeeId, locationId);
    const reserved = await this.sumPendingDaysReserved(
      employeeId,
      locationId,
      excludePendingRequestId,
    );
    const available = balance.daysRemaining - reserved;
    if (available + 1e-9 < requestedDays) {
      throw new BadRequestException(
        `Insufficient effective balance: need ${requestedDays}, available ${available} (cached ${balance.daysRemaining}, other pending ${reserved})`,
      );
    }
  }

  async create(dto: CreateTimeOffRequestDto): Promise<TimeOffRequest> {
    if (dto.startDate > dto.endDate) {
      throw new BadRequestException('startDate must be on or before endDate');
    }
    await this.assertEffectiveBalance(
      dto.employeeId,
      dto.locationId,
      dto.requestedDays,
    );
    const row = this.repo.create({
      ...dto,
      status: 'pending',
      hcmTransactionId: null,
    });
    return this.repo.save(row);
  }

  async findOne(id: string): Promise<TimeOffRequest> {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException(`Request ${id} not found`);
    return r;
  }

  async approve(id: string): Promise<TimeOffRequest> {
    const req = await this.findOne(id);
    if (req.status !== 'pending') {
      throw new BadRequestException(
        `Only pending requests can be approved (current: ${req.status})`,
      );
    }
    await this.assertEffectiveBalance(
      req.employeeId,
      req.locationId,
      req.requestedDays,
      req.id,
    );
    const hcmResult = await this.hcm.submitTimeOff(
      req.employeeId,
      req.locationId,
      req.requestedDays,
    );
    this.hcm.assertSubmitOk(hcmResult);
    const authoritative = await this.hcm.getBalance(
      req.employeeId,
      req.locationId,
    );
    await this.balanceService.setDaysRemaining(
      req.employeeId,
      req.locationId,
      authoritative,
    );
    req.status = 'approved';
    req.hcmTransactionId = hcmResult.transactionId;
    return this.repo.save(req);
  }

  async reject(id: string): Promise<TimeOffRequest> {
    const req = await this.findOne(id);
    if (req.status !== 'pending') {
      throw new BadRequestException(
        `Only pending requests can be rejected (current: ${req.status})`,
      );
    }
    req.status = 'rejected';
    return this.repo.save(req);
  }

  async cancel(id: string): Promise<TimeOffRequest> {
    const req = await this.findOne(id);
    if (req.status !== 'pending') {
      throw new BadRequestException(
        `Only pending requests can be cancelled (current: ${req.status})`,
      );
    }
    req.status = 'cancelled';
    return this.repo.save(req);
  }

  async listForEmployee(
    employeeId: string,
    status?: TimeOffRequestStatus,
  ): Promise<TimeOffRequest[]> {
    const where: { employeeId: string; status?: TimeOffRequestStatus } = {
      employeeId,
    };
    if (status) where.status = status;
    return this.repo.find({ where, order: { createdAt: 'DESC' } });
  }
}
