import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { QueueModule } from '@socialbook/common/queue';
import { RatingConsumer } from './recommendations/rating-consumer.service';
import { RecommendationsDomainModule } from './recommendations/recommendations.module';
import { RecommendationsController } from './recommendations.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, RecommendationsDomainModule, QueueModule],
  controllers: [RecommendationsController],
  providers: [KeycloakAuthGuard, RatingConsumer],
})
export class RecommendationsApiModule {}
