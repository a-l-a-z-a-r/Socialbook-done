import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { CoverThumbnailerApiModule } from './cover-thumbnailer.module';

async function bootstrap() {
  const app = await NestFactory.create(CoverThumbnailerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Cover Thumbnails API',
    description: 'Small WebP book-cover thumbnails, made in the background from review.created events',
    path: 'api/docs/cover-thumbnailer',
  }, 'cover-thumbnailer');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
