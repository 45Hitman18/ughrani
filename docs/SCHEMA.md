# Database Schema — Ughrani

All tenant-owned tables include an indexed `business_id` foreign key referencing `businesses.id`. Money is stored as integer **paise** (`BIGINT`), meters as **`NUMERIC(12, 3)` / `Decimal`**, and commission rates as integer basis points (`commission_bps`, e.g. `150` = `1.50%`). Financial records are never hard-deleted; they use soft-void fields (`is_voided`, `voided_at`, `voided_reason`, `voided_by_user_id`).

## ER Diagram

```mermaid
erDiagram
    businesses ||--o{ users : "has"
    businesses ||--o{ user_sessions : "scopes"
    users ||--o{ user_sessions : "owns"
    businesses ||--o{ parties : "has"
    parties ||--o{ parties : "primary_broker"
    businesses ||--o{ bills : "has"
    parties ||--o{ bills : "buyer"
    parties ||--o{ bills : "broker"
    businesses ||--o{ payments : "has"
    parties ||--o{ payments : "buyer"
    payments ||--o{ payment_allocations : "allocates"
    bills ||--o{ payment_allocations : "receives"
    bills ||--o{ disputes : "has"
    parties ||--o{ cheques : "buyer"
    payments ||--o{ cheques : "linked"
    parties ||--o{ follow_ups : "buyer"
    parties ||--o{ follow_ups : "broker"
    bills ||--o{ follow_ups : "tracks"
    users ||--o{ follow_ups : "assigned"
    parties ||--o{ challans : "job_worker"
    challans ||--o{ challan_receipts : "returns"
    challan_receipts ||--o{ receipt_lines : "details"
    businesses ||--o{ audit_logs : "records"
    users ||--o{ audit_logs : "actor"

    businesses {
        uuid id PK
        string name
        string city
        string currency
        string timezone
    }

    users {
        uuid id PK
        uuid business_id FK
        string email UK
        string full_name
        string phone
        string password_hash
        string role "owner | munim"
        bool is_active
    }

    user_sessions {
        uuid id PK
        uuid business_id FK
        uuid user_id FK
        string token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }

    parties {
        uuid id PK
        uuid business_id FK
        string name
        json party_types "buyer, broker, job_worker"
        uuid primary_broker_id FK
        string city
        string phone
        bigint credit_limit_paise
        int default_credit_days
        int commission_bps
        bool is_voided
    }

    bills {
        uuid id PK
        uuid business_id FK
        string bill_number "UK with business_id"
        date bill_date
        uuid buyer_id FK
        uuid broker_id FK
        bigint amount_paise
        int credit_days
        date due_date
        string transport_name
        string lr_number
        int bale_count
        string status
        bool is_voided
    }

    payments {
        uuid id PK
        uuid business_id FK
        uuid buyer_id FK
        date payment_date
        bigint amount_paise
        bigint katauti_paise
        string mode
        string reference_number
        bool is_voided
    }

    payment_allocations {
        uuid id PK
        uuid business_id FK
        uuid payment_id FK
        uuid bill_id FK
        bigint amount_paise
        bigint katauti_paise
        bool is_voided
    }

    disputes {
        uuid id PK
        uuid business_id FK
        uuid bill_id FK
        date raised_date
        text reason
        bigint disputed_amount_paise
        string status
        bool is_voided
    }

    cheques {
        uuid id PK
        uuid business_id FK
        uuid buyer_id FK
        uuid payment_id FK
        string cheque_number
        string bank_name
        date cheque_date
        bigint amount_paise
        string status
        bool is_voided
    }

    follow_ups {
        uuid id PK
        uuid business_id FK
        uuid buyer_id FK
        uuid bill_id FK
        uuid broker_id FK
        uuid assigned_user_id FK
        date follow_up_date
        string channel
        date next_follow_up_date
        string status
        bool is_voided
    }

    challans {
        uuid id PK
        uuid business_id FK
        string challan_number "UK with business_id"
        date challan_date
        uuid job_worker_id FK
        string fabric_quality
        numeric sent_meters
        int bale_count
        numeric expected_shrinkage_pct
        string status
        bool is_voided
    }

    challan_receipts {
        uuid id PK
        uuid business_id FK
        uuid challan_id FK
        string receipt_number
        date receipt_date
        bool is_voided
    }

    receipt_lines {
        uuid id PK
        uuid business_id FK
        uuid receipt_id FK
        string lot_number
        string quality_grade
        numeric received_meters
        numeric shrinkage_meters
        bool is_voided
    }

    audit_logs {
        uuid id PK
        uuid business_id FK
        uuid actor_user_id FK
        string entity_type
        string entity_id
        string action
        text reason
        json metadata_json
    }
```

## Key Constraints & Indexes
- `UNIQUE (business_id, bill_number)` on `bills`
- `UNIQUE (business_id, challan_number)` on `challans`
- `UNIQUE (email)` on `users`
- `UNIQUE (token_hash)` on `user_sessions`
- Composite tenant indexes on `bills` (`status`, `due_date`, `buyer_id`, `broker_id`), `payments` (`buyer_id`, `payment_date`), `cheques` (`buyer_id`, `cheque_date`, `status`), `follow_ups` (`follow_up_date`, `buyer_id`, `status`), `challans` (`job_worker_id`, `status`), and `audit_logs` (`entity_type`, `entity_id`, `created_at`).
