import { ApiBearerAuth, ApiQuery, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Controller, Get, HttpException, HttpStatus, Query, Req, UseGuards } from '@nestjs/common';
import { usernameFromPayload } from '../../auth/current-user';
import { KeycloakAuthGuard } from '../../auth/keycloak.guard';
import { RecommendationsService } from '../../recommendations/recommendations.service';

type AuthRequest = { user?: Record<string, unknown> };

@Controller()
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 20, default: 6 } })
  @UseGuards(KeycloakAuthGuard)
  @Get('suggestions')
  async suggestions(@Req() req: AuthRequest, @Query('limit') limitParam?: string) {
    const limit = limitParam === undefined ? 6 : Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      throw new HttpException({ error: 'Limit must be between 1 and 20' }, HttpStatus.BAD_REQUEST);
    }
    const user = usernameFromPayload(req.user);
    if (!user) throw new HttpException({ error: 'Missing user' }, HttpStatus.FORBIDDEN);
    return this.recommendations.suggestionsFor(user, limit);
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'recommendations', time: new Date().toISOString() };
  }

  @Get('suggestions/health')
  serviceHealth() {
    return this.health();
  }
}
