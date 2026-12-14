import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { DigestService } from './digest.service';
import { DigestRun, DigestRunSchema, WeeklyReview, WeeklyReviewSchema } from './schemas';

@Module({
  imports: [
    QueueModule,
    MongooseModule.forFeature([
      { name: WeeklyReview.name, schema: WeeklyReviewSchema },
      { name: DigestRun.name, schema: DigestRunSchema },
    ]),
  ],
  providers: [DigestService],
  exports: [DigestService],
})
export class DigestModule {}
