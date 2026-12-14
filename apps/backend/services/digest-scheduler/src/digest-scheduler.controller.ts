import { ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { InternalApiGuard } from '@socialbook/common';
import { DigestService } from './digest/digest.service';

@Controller()
export class DigestSchedulerController {
  constructor(private readonly digest: DigestService) {}

  /**
   * Runs last week's digest now (for a demo or after an outage). Internal key
   * only: it e-mails every active reader. force=true re-sends a week already sent;
   * the e-mail worker still drops copies a reader already got.
   */
  @ApiBearerAuth()
  @ApiQuery({ name: 'force', required: false, schema: { type: 'boolean' } })
  @UseGuards(InternalApiGuard)
  @Post('internal/digests/run')
  @HttpCode(HttpStatus.OK)
  run(@Query('force') force?: string) {
    return this.digest.run(new Date(), 'manual', force === 'true');
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'digest-scheduler', time: new Date().toISOString() };
  }
}
