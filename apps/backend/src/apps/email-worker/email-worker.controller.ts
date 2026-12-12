import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Body, Controller, Get, HttpException, HttpStatus, Put, Req, UseGuards } from '@nestjs/common';
import { usernameFromPayload } from '../../auth/current-user';
import { KeycloakAuthGuard } from '../../auth/keycloak.guard';
import { EmailPreferenceDto } from '../../dto/app.dto';
import { EmailPreferencesService } from '../../email/email-preferences.service';
import { EmailWorker } from '../../email/email-worker.service';
import { MailerService } from '../../email/mailer.service';

type AuthRequest = { user?: Record<string, unknown> };

@Controller()
export class EmailWorkerController {
  constructor(
    private readonly preferences: EmailPreferencesService,
    private readonly worker: EmailWorker,
    private readonly mailer: MailerService,
  ) {}

  private requireUser(req: AuthRequest) {
    const user = usernameFromPayload(req.user);
    if (!user) throw new HttpException({ error: 'Missing user' }, HttpStatus.FORBIDDEN);
    return user;
  }

  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @UseGuards(KeycloakAuthGuard)
  @Get('email-preferences')
  async getPreference(@Req() req: AuthRequest) {
    return { ...(await this.preferences.get(this.requireUser(req))), deliveryAvailable: this.worker.running };
  }

  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @UseGuards(KeycloakAuthGuard)
  @Put('email-preferences')
  async setPreference(@Req() req: AuthRequest, @Body() body: EmailPreferenceDto) {
    return { ...(await this.preferences.set(this.requireUser(req), body.enabled)), deliveryAvailable: this.worker.running };
  }

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'email-worker',
      smtp: this.mailer.configured ? 'configured' : 'not configured',
      time: new Date().toISOString(),
    };
  }

  @Get('email-preferences/health')
  serviceHealth() {
    return this.health();
  }
}
