import { ApiBearerAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Controller, Get, HttpException, HttpStatus, Req, UseGuards } from '@nestjs/common';
import { KeycloakAuthGuard, usernameFromPayload } from '@socialbook/common';
import { ModerationWorker } from './moderation/moderation-worker.service';

type AuthRequest = { user?: Record<string, unknown> & { realm_access?: { roles?: string[] } } };

@Controller()
export class ModerationWorkerController {
  constructor(private readonly worker: ModerationWorker) {}

  /** Latest flags. Admins only: it names the readers whose text was flagged. */
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @ApiForbiddenResponse({ description: 'Caller lacks the admin realm role' })
  @UseGuards(KeycloakAuthGuard)
  @Get('moderation/flags')
  async flags(@Req() req: AuthRequest) {
    if (!req.user?.realm_access?.roles?.includes('admin')) {
      throw new HttpException({ error: 'Admins only' }, HttpStatus.FORBIDDEN);
    }
    return { flags: await this.worker.recentFlags() };
  }

  /** The signed-in reader's own flagged reviews and comments (why a post was hidden). */
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @UseGuards(KeycloakAuthGuard)
  @Get('moderation/flags/mine')
  async mine(@Req() req: AuthRequest) {
    const user = usernameFromPayload(req.user);
    if (!user) throw new HttpException({ error: 'Missing user' }, HttpStatus.FORBIDDEN);
    return { flags: await this.worker.recentFlags(50, user) };
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'moderation-worker', time: new Date().toISOString() };
  }

  @Get('moderation/health')
  serviceHealth() {
    return this.health();
  }
}
