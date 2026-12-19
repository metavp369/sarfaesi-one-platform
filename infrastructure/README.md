# Infrastructure

Terraform for AWS Mumbai (ap-south-1) lands here: VPC, ECS Fargate, RDS PostgreSQL
(PostGIS + pgvector), ElastiCache, S3, SQS with dead-letter queues, CloudFront + WAF,
Secrets Manager / KMS. Out of scope for Phase 1; local development uses
`docker-compose.yml` at the repository root.

Requirements already shaped by the code:

- The migration owner and the API login role are different users. Run migrations with the
  owner and `DATABASE_APP_ROLE=<api role>` so the API gets `so_app` and `so_borrower`
  (no inherit).
- `FIELD_ENCRYPTION_KEYS`, `JWT_ACCESS_SECRET` and `OTP_HMAC_SECRET` come from Secrets
  Manager. The API refuses to start in staging or production with `OTP_DEV_ECHO` or the
  console SMS driver.
- The API trusts one proxy hop (ALB) for client IPs.
