import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { FanoutService } from './fanout.service';
import { FlaggedReview, FlaggedReviewSchema } from './flagged-review.schema';
import { FollowersClient } from './followers.client';
import { TimelineEntry, TimelineEntrySchema } from './timeline-entry.schema';

@Module({
  imports: [QueueModule, MongooseModule.forFeature([
    { name: TimelineEntry.name, schema: TimelineEntrySchema },
    { name: FlaggedReview.name, schema: FlaggedReviewSchema },
  ])],
  providers: [FanoutService, FollowersClient],
  exports: [FanoutService],
})
export class FeedModule {}
