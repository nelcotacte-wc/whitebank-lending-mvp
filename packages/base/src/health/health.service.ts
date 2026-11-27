import { Injectable } from '@nestjs/common';
import { DependencyUnavailableError } from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';

export interface HealthReport {
  readonly status: 'ok';
  readonly database: 'up';
}

/** Checks what the API needs to serve requests. Reads no business data. */
@Injectable()
export class HealthService {
  constructor(private readonly dataSource: DataSource) {}

  /** Resolves when the database answers; otherwise DEPENDENCY_UNAVAILABLE (503). */
  async check(): Promise<HealthReport> {
    try {
      await this.dataSource.query('SELECT 1');
    } catch (error) {
      throw new DependencyUnavailableError('database', { cause: error });
    }
    return { status: 'ok', database: 'up' };
  }
}
