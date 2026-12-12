import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Rating, RatingSchema } from './rating.schema';
import { RecommendationsService } from './recommendations.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Rating.name, schema: RatingSchema }])],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsDomainModule {}
