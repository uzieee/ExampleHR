import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';

export type HcmSubmitResult =
  | { ok: true; transactionId: string }
  | { ok: false; message: string; status: number };

@Injectable()
export class HcmHttpService {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  private baseUrl(): string {
    return this.config.get<string>('HCM_BASE_URL', 'http://127.0.0.1:0');
  }

  async getBalance(employeeId: string, locationId: string): Promise<number> {
    const url = `${this.baseUrl()}/balances/${encodeURIComponent(employeeId)}/${encodeURIComponent(locationId)}`;
    try {
      const res = await firstValueFrom(
        this.http.get<{ daysRemaining: number }>(url),
      );
      return res.data.daysRemaining;
    } catch (e) {
      this.rethrowAsBadGateway(e);
    }
  }

  async submitTimeOff(
    employeeId: string,
    locationId: string,
    requestedDays: number,
  ): Promise<HcmSubmitResult> {
    const url = `${this.baseUrl()}/time-off`;
    try {
      const res = await firstValueFrom(
        this.http.post<{ transactionId: string }>(url, {
          employeeId,
          locationId,
          requestedDays,
        }),
      );
      return { ok: true, transactionId: res.data.transactionId };
    } catch (e) {
      const err = e as AxiosError<{ message?: string; error?: string }>;
      if (err.response?.status === 400 || err.response?.status === 422) {
        const msg =
          err.response.data?.message ||
          err.response.data?.error ||
          'HCM rejected time-off';
        return { ok: false, message: msg, status: err.response.status };
      }
      this.rethrowAsBadGateway(e);
    }
  }

  private rethrowAsBadGateway(e: unknown): never {
    const err = e as AxiosError;
    throw new BadGatewayException(
      err.message || 'HCM request failed',
      err.code,
    );
  }

  assertSubmitOk(result: HcmSubmitResult): asserts result is {
    ok: true;
    transactionId: string;
  } {
    if (!result.ok) {
      throw new UnprocessableEntityException(result.message);
    }
  }
}
