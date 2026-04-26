import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { BalanceService } from './balance.service';
import { BatchSyncBalancesDto } from './dto/batch-sync-balances.dto';
import { HcmHttpService } from '../hcm/hcm-http.service';

@Controller()
export class BalanceController {
  constructor(
    private readonly balanceService: BalanceService,
    private readonly hcm: HcmHttpService,
  ) {}

  /**
   * Simulates the HCM batch job pushing the full corpus of balances into ExampleHR.
   */
  @Post('integrations/hcm/balances/batch')
  async batchSync(@Body() body: BatchSyncBalancesDto) {
    const applied = await this.balanceService.syncBatchFromHcm(body.records);
    return { applied };
  }

  @Get('employees/:employeeId/balances')
  async getCachedBalance(
    @Param('employeeId') employeeId: string,
    @Query('locationId') locationId: string,
  ) {
    if (!locationId) {
      throw new BadRequestException('locationId query parameter is required');
    }
    const b = await this.balanceService.getCached(employeeId, locationId);
    return {
      employeeId: b.employeeId,
      locationId: b.locationId,
      daysRemaining: b.daysRemaining,
      updatedAt: b.updatedAt,
    };
  }

  /**
   * Reads authoritative balance from HCM realtime API and refreshes local cache.
   */
  @Post('employees/:employeeId/balances/refresh')
  async refreshFromHcm(
    @Param('employeeId') employeeId: string,
    @Query('locationId') locationId: string,
  ) {
    if (!locationId) {
      throw new BadRequestException('locationId query parameter is required');
    }
    const days = await this.hcm.getBalance(employeeId, locationId);
    const b = await this.balanceService.refreshFromHcmValue(
      employeeId,
      locationId,
      days,
    );
    return {
      employeeId: b.employeeId,
      locationId: b.locationId,
      daysRemaining: b.daysRemaining,
      updatedAt: b.updatedAt,
      source: 'hcm_realtime',
    };
  }
}
