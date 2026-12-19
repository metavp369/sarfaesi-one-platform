## What and why

## How it was tested

## Checklist

- [ ] Migrations are new files (applied migrations are never edited) and backward-compatible
- [ ] New routes declare `@Public()` or `@RequirePermissions(...)`
- [ ] No borrower data reaches marketplace, search, events or logs
- [ ] Sensitive or admin actions write an audit event
- [ ] User-facing strings exist in en, hi and mr
