import { ApiBearerAuth, ApiQuery, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Controller, Get, HttpException, HttpStatus, Query, UseGuards } from '@nestjs/common';
import { KeycloakAuthGuard } from '@socialbook/common';
import { IndexerService } from './search/indexer.service';

@Controller()
export class SearchIndexerController {
  constructor(private readonly indexer: IndexerService) {}

  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  @ApiQuery({ name: 'q', required: true, schema: { type: 'string', minLength: 2, maxLength: 100 } })
  @UseGuards(KeycloakAuthGuard)
  @Get('search')
  async search(@Query('q') query?: string) {
    const text = (query ?? '').trim();
    if (text.length < 2 || text.length > 100) {
      throw new HttpException({ error: 'Search text must be 2 to 100 characters' }, HttpStatus.BAD_REQUEST);
    }
    return { results: await this.indexer.search(text) };
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'search-indexer', pending: this.indexer.batcher.size, time: new Date().toISOString() };
  }

  @Get('search/health')
  serviceHealth() {
    return this.health();
  }
}
