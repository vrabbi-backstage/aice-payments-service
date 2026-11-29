# Security baseline (enforced by the policy gate and CI)

- Never commit secrets, tokens, AWS keys or private keys. Use AWS Secrets Manager (runtime) or GitHub Actions secrets/OIDC (CI).
- No long-lived AWS credentials anywhere. CI uses GitHub OIDC; workloads use IAM roles (Lambda execution role / EKS Pod Identity).
- IAM policies are least privilege: explicit actions and resource ARNs, no `"Action": "*"` and no `"Resource": "*"` for write actions.
- Validate all external input at the boundary (zod / pydantic). Return 400 with details, never stack traces.
- Do not log PII (emails, addresses, card data). Log ids.
- Dependencies: no packages with known critical CVEs; prefer the Node/AWS SDK built-ins over new dependencies.
