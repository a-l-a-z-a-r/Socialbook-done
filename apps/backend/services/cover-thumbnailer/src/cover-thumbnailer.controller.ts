import { ApiNotFoundResponse, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import { Controller, Get, HttpException, HttpStatus, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { hashUrl, ThumbnailerService } from './covers/thumbnailer.service';

@Controller()
export class CoverThumbnailerController {
  constructor(private readonly thumbnailer: ThumbnailerService) {}

  /** Turns an original cover URL into its thumbnail path (if one was made). */
  @ApiQuery({ name: 'url', required: true })
  @Get('covers/lookup')
  lookup(@Query('url') url?: string) {
    if (!url || !this.thumbnailer.isAllowed(url)) {
      throw new HttpException({ error: 'Unsupported cover URL' }, HttpStatus.BAD_REQUEST);
    }
    return { path: `/api/covers/${hashUrl(url)}.webp` };
  }

  // Declared before covers/:file so "health" is not read as a file name.
  @Get('covers/health')
  serviceHealth() {
    return this.health();
  }

  /** Public, like the original covers: thumbnails hold no private data. */
  @ApiOkResponse({ description: 'A WebP image' })
  @ApiNotFoundResponse({ description: 'No thumbnail yet' })
  @Get('covers/:file')
  async thumbnail(@Param('file') file: string, @Res() res: Response) {
    const match = /^([a-f0-9]{32})\.webp$/.exec(file);
    const found = match ? await this.thumbnailer.find(match[1]) : null;
    if (!found) {
      res.status(HttpStatus.NOT_FOUND).json({ error: 'Thumbnail not found' });
      return;
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    const data = found.data as unknown as Buffer | { buffer: Buffer };
    res.send(Buffer.isBuffer(data) ? data : Buffer.from(data.buffer));
  }

  @Get('health')
  health() {
    return { status: 'ok', service: 'cover-thumbnailer', time: new Date().toISOString() };
  }
}
