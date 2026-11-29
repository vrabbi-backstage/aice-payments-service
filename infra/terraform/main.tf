# Lambda + API Gateway HTTP API for a ShopFlow service, via the platform module.
# Tags wire every resource into the Backstage catalog graph (aws-tagging-policy rule):
# Backstage's AWS ingestion turns them into owner + dependencyOf relations.
terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.80" }
  }
  backend "s3" {} # bucket/key/region passed by CI: -backend-config
}

variable "region" {
  type    = string
  default = "us-east-1"
}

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

module "service" {
  source = "git::https://github.com/vrabbi-backstage/aice-setup.git//terraform/modules/lambda-http-service?ref=main"

  name           = "payments-service"
  description    = "Charges and refunds customer payments; emails receipts through notifications."
  source_file    = "${path.module}/../../dist/index.mjs"
  api_env_name   = "PAYMENTS_API_URL"
  dynamodb_table = null
  environment    = { NOTIFICATIONS_API_URL = data.aws_ssm_parameter.notifications_url.value }
}

output "api_url" {
  value = module.service.api_url
}
