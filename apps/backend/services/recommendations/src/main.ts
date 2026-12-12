import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { RecommendationsApiModule } from './recommendations.module';

async function bootstrap() {
  const app = await NestFactory.create(RecommendationsApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Recommendations API',
    description: '"Readers like you" collaborative-filtering suggestions',
    path: 'api/docs/recommendations',
  }, 'recommendations');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
