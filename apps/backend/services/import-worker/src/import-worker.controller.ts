import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { KeycloakAuthGuard } from '@socialbook/common';
import { ImportWorker } from './imports/import-worker.service';

@Controller()
export class ImportWorkerController {
  constructor(private readonly worker: ImportWorker) {}

  /** The latest finished import jobs (what the worker did with each request). */
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @UseGuards(KeycloakAuthGuard)
  @Get('import-jobs')
  async recent() {
    return { jobs: await this.worker.recentJobs() };
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'import-worker', time: new Date().toISOString() };
  }

  @Get('import-jobs/health')
  serviceHealth() {
    return this.health();
  }
}
