import { ApiBearerAuth, ApiQuery, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Controller, Get, HttpException, HttpStatus, Query, Req, UseGuards } from '@nestjs/common';
import { KeycloakAuthGuard, usernameFromPayload } from '@socialbook/common';
import { FanoutService } from './feed/fanout.service';

type AuthRequest = { user?: Record<string, unknown> };

@Controller()
export class FeedFanoutController {
  constructor(private readonly fanout: FanoutService) {}

  /** The signed-in reader's timeline: their own and followed readers' activity. */
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } })
  @UseGuards(KeycloakAuthGuard)
  @Get('timeline')
  async timeline(@Req() req: AuthRequest, @Query('limit') limitParam?: string) {
    const limit = limitParam === undefined ? 30 : Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new HttpException({ error: 'Limit must be between 1 and 100' }, HttpStatus.BAD_REQUEST);
    }
    const user = usernameFromPayload(req.user);
    if (!user) throw new HttpException({ error: 'Missing user' }, HttpStatus.FORBIDDEN);
    return { entries: await this.fanout.timeline(user, limit) };
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'feed-fanout', time: new Date().toISOString() };
  }

  @Get('timeline/health')
  serviceHealth() {
    return this.health();
  }
}
