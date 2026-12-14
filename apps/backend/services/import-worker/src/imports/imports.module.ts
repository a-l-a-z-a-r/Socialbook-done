import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { CatalogBook, CatalogBookSchema } from './catalog-book.schema';
import { ImportJob, ImportJobSchema } from './import-job.schema';
import { ImportWorker } from './import-worker.service';
import { OpenLibraryClient } from './open-library.client';

@Module({
  imports: [
    QueueModule,
    MongooseModule.forFeature([
      { name: ImportJob.name, schema: ImportJobSchema },
      { name: CatalogBook.name, schema: CatalogBookSchema },
    ]),
  ],
  providers: [ImportWorker, OpenLibraryClient],
  exports: [ImportWorker],
})
export class ImportsModule {}
