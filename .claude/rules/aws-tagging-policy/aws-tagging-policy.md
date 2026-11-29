# AWS tagging policy

Every AWS resource created by Terraform must carry these tags (set them once with the provider's
`default_tags`, not per resource):

| Tag | Value | Why |
| --- | --- | --- |
| `owner` | owning Backstage group, e.g. `team-payments` | Backstage sets `spec.owner` from it |
| `system` | Backstage system, e.g. `shopflow` | groups the resource with its system |
| `dependencyOf` | `component:default/<component-name>` | creates the component -> resource edge in the catalog graph |
| `managed-by` | `terraform` | provenance |
| `repo` | `github.com/vrabbi-backstage/<repo>` | provenance |

Example:

```hcl
provider "aws" {
  region = var.region
  default_tags {
    tags = {
      owner        = "team-payments"
      system       = "shopflow"
      dependencyOf = "component:default/payments-service"
      managed-by   = "terraform"
      repo         = "github.com/vrabbi-backstage/aice-payments-service"
    }
  }
}
```
