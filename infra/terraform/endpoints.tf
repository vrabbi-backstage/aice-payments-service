# Base URL of notifications-api, published by notifications-service's Terraform.
# The env var name matches the API entity's aice.io/base-url-env annotation in Backstage.
data "aws_ssm_parameter" "notifications_url" {
  name = "/shopflow/apis/NOTIFICATIONS_API_URL"
}
