import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { HcmHttpService } from './hcm-http.service';

@Module({
  imports: [
    HttpModule.register({
      timeout: 10_000,
      maxRedirects: 0,
    }),
  ],
  providers: [HcmHttpService],
  exports: [HcmHttpService],
})
export class HcmModule {}
