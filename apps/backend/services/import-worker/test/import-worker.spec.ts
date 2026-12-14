import { ImportWorker, IMPORT_QUEUE } from '../src/imports/import-worker.service';
import { OpenLibraryClient, PermanentImportError } from '../src/imports/open-library.client';

const found = [{ key: '/works/OL1W', title: 'Dune', authors: ['Frank Herbert'], firstPublishYear: 1965 }];

function setup(search: jest.Mock, exists = false) {
  const jobs = { exists: jest.fn().mockResolvedValue(exists), create: jest.fn().mockResolvedValue({}) };
  const books = { bulkWrite: jest.fn().mockResolvedValue({}) };
  const queue = { configured: false, consumeForever: jest.fn() };
  const worker = new ImportWorker(queue as any, { search } as any, jobs as any, books as any);
  return { worker, jobs, books, queue };
}

describe('ImportWorker', () => {
  it('imports the books Open Library finds and records the job', async () => {
    const { worker, jobs, books } = setup(jest.fn().mockResolvedValue(found));
    await expect(worker.handleEvent('import.requested', 'evt-1', { query: 'dune' })).resolves.toBe('imported');
    expect(books.bulkWrite.mock.calls[0][0][0].updateOne).toMatchObject({ filter: { key: '/works/OL1W' }, upsert: true });
    expect(jobs.create).toHaveBeenCalledWith(expect.objectContaining({ sourceEventId: 'evt-1', status: 'imported', books: 1 }));
  });

  it('skips a redelivered job', async () => {
    const search = jest.fn();
    const { worker } = setup(search, true);
    await expect(worker.handleEvent('import.requested', 'evt-1', { query: 'dune' })).resolves.toBe('duplicate');
    expect(search).not.toHaveBeenCalled();
  });

  it('records a query Open Library refuses instead of retrying it', async () => {
    const { worker, books } = setup(jest.fn().mockRejectedValue(new PermanentImportError('400')));
    await expect(worker.handleEvent('import.requested', 'evt-2', { query: '?' })).resolves.toBe('rejected');
    expect(books.bulkWrite).not.toHaveBeenCalled();
  });

  it('throws on an outage so the queue retries and then dead-letters', async () => {
    const { worker, jobs } = setup(jest.fn().mockRejectedValue(new Error('503')));
    await expect(worker.handleEvent('import.requested', 'evt-3', { query: 'dune' })).rejects.toThrow('503');
    expect(jobs.create).not.toHaveBeenCalled();
  });

  it('reports an empty result and a lost race as such', async () => {
    const { worker, jobs } = setup(jest.fn().mockResolvedValue([]));
    await expect(worker.handleEvent('import.requested', 'evt-4', { query: 'zzz' })).resolves.toBe('empty');
    jobs.create.mockRejectedValueOnce({ code: 11000 });
    await expect(worker.handleEvent('import.requested', 'evt-5', { query: 'zzz' })).resolves.toBe('duplicate');
  });

  it('consumes its own queue with a dead-letter queue only when RabbitMQ is configured', () => {
    const { worker, queue } = setup(jest.fn());
    worker.onModuleInit();
    expect(queue.consumeForever).not.toHaveBeenCalled();
    queue.configured = true;
    worker.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(IMPORT_QUEUE, expect.any(Function), expect.any(Function));
    expect(IMPORT_QUEUE.deadLetterQueue).toBe('socialbook.import-jobs-dead-letter');
    worker.onModuleDestroy();
  });
});

describe('OpenLibraryClient', () => {
  const client = new OpenLibraryClient();
  const reply = (status: number, body: unknown = {}) =>
    jest.fn().mockResolvedValue({ status, ok: status < 300, json: async () => body }) as unknown as typeof fetch;

  it('maps search results to catalogue books', async () => {
    const books = await client.search('dune', 5, reply(200, { docs: [
      { key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 42 },
      { title: 'no key' },
    ] }));
    expect(books).toEqual([{ key: '/works/OL1W', title: 'Dune', authors: ['Frank Herbert'], firstPublishYear: 1965,
      coverUrl: 'https://covers.openlibrary.org/b/id/42-M.jpg' }]);
  });

  it('treats 4xx as permanent and 5xx as retryable', async () => {
    await expect(client.search('x', 5, reply(400))).rejects.toBeInstanceOf(PermanentImportError);
    const outage = client.search('x', 5, reply(502));
    await expect(outage).rejects.toThrow('502');
    await expect(outage).rejects.not.toBeInstanceOf(PermanentImportError);
  });
});
