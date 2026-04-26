import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'path';
import { BalanceModule } from './balance/balance.module';
import { HealthModule } from './health/health.module';
import { TimeOffRequestModule } from './time-off-request/time-off-request.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database:
        process.env.DATABASE_PATH ?? join(process.cwd(), 'examplehr.sqlite'),
      autoLoadEntities: true,
      synchronize: true,
    }),
    HealthModule,
    BalanceModule,
    TimeOffRequestModule,
  ],
})
export class AppModule {}
