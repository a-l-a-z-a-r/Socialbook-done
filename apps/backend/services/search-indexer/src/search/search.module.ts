import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { FlaggedReview, FlaggedReviewSchema } from './flagged-review.schema';
import { IndexerService } from './indexer.service';
import { SearchDocument, SearchDocumentSchema } from './search-document.schema';

@Module({
  imports: [QueueModule, MongooseModule.forFeature([
    { name: SearchDocument.name, schema: SearchDocumentSchema },
    { name: FlaggedReview.name, schema: FlaggedReviewSchema },
  ])],
  providers: [IndexerService],
  exports: [IndexerService],
})
export class SearchModule {}
