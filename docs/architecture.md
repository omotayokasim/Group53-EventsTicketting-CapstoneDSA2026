# Architecture

## Layers

```mermaid
flowchart TD
  Routes["HTTP Routes"]
  Services["Services"]
  Rules["Domain rules"]
  Repositories["Repositories"]
  Data["Data Store"]

  Routes --> Services
  Services --> Rules
  Services --> Repositories
  Repositories --> Data
```

- **Routes** may translate HTTP requests and responses and call services; they may not implement business rules or access repositories directly.
- **Services** may coordinate domain rules and repositories; they may not render HTTP responses or depend on routes.
- **Domain rules** may validate state and implement booking/state invariants; they may not access HTTP, repositories, or persistence.
- **Repositories** may read and write stored data; they may not implement HTTP concerns or call routes/services.
- **Data store** holds persistent or in-memory records and exposes no upward application dependencies; repositories are the only application layer that should access it.

This model is conceptual for Build 3. It describes the intended layered boundaries and entity relationships; it does not require a database, authentication implementation, or later API features.

## Data model

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--|{ TICKET_TIERS : contains
  TICKET_TIERS ||--o{ BOOKINGS : sold_as

  USERS {
    string id PK
    string name
  }
  EVENTS {
    string id PK
    string organizerId FK
    string title
    string city
    string venue
    string date
    string status
  }
  TICKET_TIERS {
    string id PK
    string eventId FK
    string name
    integer priceCents
    integer capacity
    integer sold
  }
  BOOKINGS {
    string id PK
    string userId FK
    string tierId FK
    string reference
    integer quantity
    integer totalCents
    string status
  }
```

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```
