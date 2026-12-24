# Ingestion fixtures

All fixtures here are **synthetic**. They copy the _shape_ of what each source
returned when it was inspected on 2026-12-19 (field names, nesting, value
formats), but every value is invented: no real borrower, officer, property or
auction appears. Real captures are not committed, because the sources' terms
forbid storing or redistributing their content without permission and because
listings carry personal data.

| File                    | Shape of                                                                       |
| ----------------------- | ------------------------------------------------------------------------------ |
| `baanknet-listing.json` | `POST baanknet.com/api/v1/auction/detail/auction-listing` response             |
| `bank-index.html`       | a bank "sale notices" page linking PDF notices                                 |
| `sale-notice.ts`        | text of a typical SARFAESI Rule 8(6) e-auction sale notice, plus a PDF builder |
