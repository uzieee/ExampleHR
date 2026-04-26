import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto';
import { TimeOffRequestService } from './time-off-request.service';
import { TimeOffRequestStatus } from './time-off-request.entity';

@Controller('time-off/requests')
export class TimeOffRequestController {
  constructor(private readonly service: TimeOffRequestService) {}

  @Post()
  create(@Body() dto: CreateTimeOffRequestDto) {
    return this.service.create(dto);
  }

  @Get()
  list(
    @Query('employeeId') employeeId: string,
    @Query('status') status?: TimeOffRequestStatus,
  ) {
    if (!employeeId) {
      throw new BadRequestException('employeeId query parameter is required');
    }
    return this.service.listForEmployee(employeeId, status);
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id/approve')
  approve(@Param('id') id: string) {
    return this.service.approve(id);
  }

  @Patch(':id/reject')
  reject(@Param('id') id: string) {
    return this.service.reject(id);
  }

  @Patch(':id/cancel')
  cancel(@Param('id') id: string) {
    return this.service.cancel(id);
  }
}
