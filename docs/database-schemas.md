# Database schemas

SocialBook has one MongoDB database per service, all on the same MongoDB server
(`socialbook-mongo-0`). No service reads another service's database. User
accounts, passwords and e-mail addresses live only in Keycloak's PostgreSQL.

How to read the diagrams:

- `PK` primary key, `FK` a reference to another collection in the same database; unique fields say so in their note.
- Relations are drawn only **inside** a database. A field such as
  `notifications.reviewId` or `ratings.user` is a plain string that points into
  another service; the owning service checks it, and there is no foreign key,
  join or cascade across services.
- `user`, `ownerId`, `friendId`, `owner` and similar fields hold a Keycloak
  username.
- Copies such as `ratings`, `search_documents`, `timeline_entries` and
  `weekly_reviews` are built from RabbitMQ events (`review.created`). A unique
  `sourceEventId` (or `reviewId`) makes a redelivered event harmless.

The schemas come from the Mongoose `*.schema.ts` files under
`apps/backend/services/*/src`.

| Database | Service | Collections |
|---|---|---|
| [reviews](#reviews) | reviews | reviews, comments |
| [users](#users) | users | profiles |
| [social](#social) | social | friends |
| [booklists](#booklists) | booklists | booklists, booklistitems |
| [notifications](#notifications) | notifications | notifications |
| [recommendations](#recommendations) | recommendations | ratings |
| [email](#email) | email-worker | email_preferences, email_deliveries |
| [imports](#imports) | import-worker | import_jobs, catalog_books |
| [timeline](#timeline) | feed-fanout | timeline_entries, flagged_reviews |
| [moderation](#moderation) | moderation-worker | flags |
| [search](#search) | search-indexer | search_documents, flagged_reviews |
| [covers](#covers) | cover-thumbnailer | thumbnails |
| [digest](#digest) | digest-scheduler | weekly_reviews, digest_runs |
| [keycloak](#keycloak-postgresql) | Keycloak | user_entity and related tables |

## reviews

Reviews, ratings and comments. A review also embeds a legacy `comments` array;
new comments live in their own collection so they can be paged and carry the
outbox flags that publish `review.commented`.

```mermaid
erDiagram
    REVIEWS ||--o{ COMMENTS : "has"
    REVIEWS {
        ObjectId id PK
        string user "Keycloak username"
        string book "indexed"
        number rating "1 to 5"
        string review
        string genre
        string status "default review"
        string coverUrl "optional"
        array comments "embedded, legacy"
        date created_at "indexed"
    }
    COMMENTS {
        ObjectId id PK
        string reviewId FK
        string user "Keycloak username"
        string message
        string parentCommentId FK "optional, reply to a comment"
        string notificationTarget "hidden"
        boolean notificationPending "hidden, outbox"
        boolean notificationFailed "hidden"
        date created_at
    }
```

Indexes: `reviews {created_at: -1}`, `{book: 1, created_at: -1}`,
`{user: 1, created_at: -1}`; `comments {reviewId: 1, created_at: -1}`,
`{parentCommentId: 1}`, plus one for pending outbox rows.

## users

Profile pictures only; the account itself is in Keycloak.

```mermaid
erDiagram
    PROFILES {
        ObjectId id PK
        string username "unique, Keycloak username"
        string imageUrl "optional"
        date createdAt
        date updatedAt
    }
```

## social

Who follows whom: one document per follow.

```mermaid
erDiagram
    FRIENDS {
        ObjectId id PK
        string ownerId "Keycloak username, follower"
        string friendId "Keycloak username, followed"
        date createdAt
        date updatedAt
    }
```

Indexes: `{ownerId: 1, friendId: 1}` unique, `{friendId: 1, createdAt: -1}`.

## booklists

Reading lists and the books in them.

```mermaid
erDiagram
    BOOKLISTS ||--o{ BOOKLISTITEMS : "contains"
    BOOKLISTS {
        ObjectId id PK
        string ownerId "Keycloak username"
        string name
        string description "optional"
        string visibility "public, private or unlisted"
        string coverUrl "optional"
        number totalItems "default 0"
        date createdAt
        date updatedAt
    }
    BOOKLISTITEMS {
        ObjectId id PK
        string booklistId FK
        string bookId
        string addedById "Keycloak username"
        number position "default 0"
        string notes "optional"
        date addedAt
    }
```

Indexes: `booklists {ownerId: 1, updatedAt: -1}`, `{visibility: 1, updatedAt: -1}`;
`booklistitems {booklistId: 1, position: 1, addedAt: -1}`.

## notifications

Each reader's inbox, written from `review.commented` and `booklist.updated`.

```mermaid
erDiagram
    NOTIFICATIONS {
        ObjectId id PK
        string user "Keycloak username, recipient"
        string actor "optional"
        string message "optional"
        string type "optional"
        string reviewId "optional, owned by reviews"
        string booklistId "optional, owned by booklists"
        string commentId "optional, owned by reviews"
        boolean read "default false"
        string sourceEventId "unique, hidden, sparse"
        date created_at
    }
```

Indexes: `{user: 1, created_at: -1}`, `{sourceEventId: 1}` unique and sparse.

## recommendations

Its own copy of ratings, built from `review.created`, for "readers like you".

```mermaid
erDiagram
    RATINGS {
        ObjectId id PK
        string user "Keycloak username"
        string book "indexed"
        string genre "optional"
        number rating "1 to 5"
        date ratedAt
    }
```

Indexes: `{user: 1, book: 1}` unique, `{book: 1}`.

## email

E-mail opt-in and delivery receipts. No e-mail addresses are stored; the worker
looks them up in Keycloak when it sends.

```mermaid
erDiagram
    EMAIL_PREFERENCES {
        ObjectId id PK
        string user "unique, Keycloak username"
        boolean enabled "default false"
        date updated_at
    }
    EMAIL_DELIVERIES {
        ObjectId id PK
        string sourceEventId "unique"
        string user "Keycloak username"
        string type "event topic"
        date sentAt "TTL 30 days"
    }
```

Indexes: `email_deliveries {sentAt: 1}` with `expireAfterSeconds` of 30 days.

## imports

Import jobs from `import.requested` and the book catalogue from Open Library.

```mermaid
erDiagram
    IMPORT_JOBS {
        ObjectId id PK
        string sourceEventId "unique"
        string query
        string source "optional"
        string status "job status"
        number books "default 0"
        number durationMs "default 0"
        date createdAt "indexed"
        date updatedAt
    }
    CATALOG_BOOKS {
        ObjectId id PK
        string key "unique, Open Library key"
        string title "text index"
        array authors "text index"
        number firstPublishYear "optional"
        string coverUrl "optional"
        date createdAt
        date updatedAt
    }
```

Indexes: `import_jobs {createdAt: -1}`; `catalog_books` text index on
`title` and `authors`.

## timeline

Per-reader timelines written by fanning out `review.created` and
`booklist.updated` to followers. `flagged_reviews` is filled from
`review.flagged` so flagged reviews stay hidden.

```mermaid
erDiagram
    TIMELINE_ENTRIES }o--o| FLAGGED_REVIEWS : "hidden when flagged"
    TIMELINE_ENTRIES {
        ObjectId id PK
        string owner "Keycloak username, timeline owner"
        string actor "Keycloak username"
        string kind "review or booklist"
        string text
        string book "optional"
        number rating "optional"
        string reviewId "optional, owned by reviews"
        string booklistId "optional, owned by booklists"
        string sourceEventId
        boolean hidden "default false"
        date createdAt
    }
    FLAGGED_REVIEWS {
        ObjectId id PK
        string reviewId "unique, owned by reviews"
    }
```

Indexes: `{owner: 1, sourceEventId: 1}` unique, `{owner: 1, hidden: 1, createdAt: -1}`,
`{reviewId: 1}`.

## moderation

Rule-based flags (blocked words, too many links, shouting, repeated characters).

```mermaid
erDiagram
    FLAGS {
        ObjectId id PK
        string sourceEventId "unique"
        string reviewId "owned by reviews"
        string commentId "optional, owned by reviews"
        string user "Keycloak username"
        string source "review or comment"
        array reasons
        date createdAt "indexed"
        date updatedAt
    }
```

## search

A searchable copy of each review. Flagged reviews are left out of results.

```mermaid
erDiagram
    SEARCH_DOCUMENTS }o--o| FLAGGED_REVIEWS : "excluded when flagged"
    SEARCH_DOCUMENTS {
        ObjectId id PK
        string reviewId "unique, owned by reviews"
        string user "Keycloak username"
        string book "text index"
        string genre "optional"
        number rating
        string review "text index"
        date createdAt
        date indexedAt
    }
    FLAGGED_REVIEWS {
        ObjectId id PK
        string reviewId "unique, owned by reviews"
    }
```

## covers

WebP cover thumbnails, one per cover URL.

```mermaid
erDiagram
    THUMBNAILS {
        ObjectId id PK
        string hash "unique, hash of the source URL"
        string sourceUrl
        binary data "WebP image"
        number originalBytes
        date createdAt
    }
```

## digest

Weekly tallies of `review.created` and a record of each Monday run, which
publishes `digest.weekly`.

```mermaid
erDiagram
    WEEKLY_REVIEWS }o--|| DIGEST_RUNS : "summed by weekStart"
    WEEKLY_REVIEWS {
        ObjectId id PK
        string sourceEventId "unique"
        string weekStart "indexed"
        string user "Keycloak username"
        string book
        number rating
    }
    DIGEST_RUNS {
        ObjectId id PK
        string weekStart "unique"
        number recipients
        date ranAt
    }
```

## keycloak (PostgreSQL)

Keycloak's own relational schema, managed by Keycloak and not by SocialBook.
SocialBook reads and changes accounts only through Keycloak's API. Realm:
`Userenter`.

```mermaid
erDiagram
    USER_ENTITY ||--o{ CREDENTIAL : "has"
    USER_ENTITY ||--o{ USER_ROLE_MAPPING : "has"
    KEYCLOAK_ROLE ||--o{ USER_ROLE_MAPPING : "granted by"
    USER_ENTITY {
        uuid id PK
        text username "unique"
        text email "the only copy of the address"
        boolean enabled "set by admin"
        uuid realm_id
    }
    CREDENTIAL {
        uuid id PK
        uuid user_id FK
        text type "password"
        text secret_data "salted hash"
    }
    KEYCLOAK_ROLE {
        uuid id PK
        text name "for example admin"
    }
    USER_ROLE_MAPPING {
        uuid role_id FK
        uuid user_id FK
    }
```
