import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ApplicationStatus, type MoneyDecimal, OPEN_APPLICATION_STATUSES } from '@whitebank-lending-mvp/core';
import { type EntityManager, In, Repository } from 'typeorm';
import { Application } from './application.entity';

/** What the caller decides at creation. The id, reference, status, version and timestamps are set here or by the database. */
export interface NewApplication {
  readonly tenantId: string;
  readonly applicantId: string;
  readonly loanProductId: string;
  readonly productCode: string;
  readonly ruleSetId: string;
  readonly scorecardId: string;
  readonly amount: MoneyDecimal;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: MoneyDecimal;
  readonly verifiedMonthlyIncome: MoneyDecimal;
  readonly submissionKey: string;
  readonly submissionFingerprint: string;
  readonly createdBy: string;
}

/**
 * Reads, and the one insert. Status and version change only in
 * ApplicationLifecycle, which updates conditionally on both; there is no
 * general save here.
 */
/** What `listPage` reads: a tenant's cases in the given statuses, at most `limit`, after `cursorId` when given. */
export interface ListPageOptions {
  readonly tenantId: string;
  readonly statuses: readonly ApplicationStatus[];
  readonly limit: number;
  readonly cursorId?: string | undefined;
}

@Injectable()
export class ApplicationsRepository {
  constructor(@InjectRepository(Application) private readonly applications: Repository<Application>) {}

  /** Inserts at DRAFT, version 1, and returns the row with its database-assigned reference. */
  async insertDraft(manager: EntityManager, application: NewApplication): Promise<Application> {
    const id = randomUUID();
    await manager.insert(Application, { ...application, id, status: ApplicationStatus.Draft });
    return manager.findOneByOrFail(Application, { id });
  }

  findByIdInTenant(id: string, tenantId: string, manager?: EntityManager): Promise<Application | null> {
    return this.repository(manager).findOneBy({ id, tenantId });
  }

  /** The case a submission key already created, if any (idempotent replay). */
  findBySubmissionKey(tenantId: string, submissionKey: string, manager?: EntityManager): Promise<Application | null> {
    return this.repository(manager).findOneBy({ tenantId, submissionKey });
  }

  /** The applicant's open application for a product code, if any (the duplicate pre-check). */
  findOpenForApplicant(
    tenantId: string,
    applicantId: string,
    productCode: string,
    manager?: EntityManager,
  ): Promise<Application | null> {
    return this.repository(manager).findOneBy({
      tenantId,
      applicantId,
      productCode,
      status: In([...OPEN_APPLICATION_STATUSES]),
    });
  }

  /** Newest first, capped. Pass the role's view of statuses (design D8). */
  listInStatuses(tenantId: string, statuses: readonly ApplicationStatus[], limit: number): Promise<Application[]> {
    if (statuses.length === 0) {
      return Promise.resolve([]);
    }
    return this.applications.find({
      where: { tenantId, status: In([...statuses]) },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  /**
   * Keyset page: the caller's cases in the given statuses, newest first, strictly after the cursor case, at most
   * `limit` rows (design D1). The cursor row's `created_at` is compared inside the SQL statement and never read
   * into a JS Date, which would cut Postgres's microseconds to milliseconds; the id breaks ties. The cursor row is
   * looked up in the same tenant, so another tenant's id matches nothing. Without a cursor it is the first page.
   */
  listPage(options: ListPageOptions): Promise<Application[]> {
    const { tenantId, statuses, limit, cursorId } = options;
    if (statuses.length === 0) {
      return Promise.resolve([]);
    }
    const query = this.applications
      .createQueryBuilder('a')
      .where('a.tenant_id = :tenantId', { tenantId })
      .andWhere('a.status IN (:...statuses)', { statuses: [...statuses] });
    if (cursorId !== undefined) {
      query.andWhere(
        '(a.created_at, a.id) < (SELECT c.created_at, c.id FROM applications c WHERE c.id = :cursorId AND c.tenant_id = :tenantId)',
        { cursorId },
      );
    }
    return query.orderBy('a.created_at', 'DESC').addOrderBy('a.id', 'DESC').limit(limit).getMany();
  }

  private repository(manager: EntityManager | undefined): Repository<Application> {
    return manager ? manager.getRepository(Application) : this.applications;
  }
}
