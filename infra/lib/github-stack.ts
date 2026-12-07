import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as rg from 'aws-cdk-lib/aws-resourcegroups'
import type { Construct } from 'constructs'

export interface GitHubStackProps extends StackProps {
  org: string
  repo: string
  /** GitHub's numeric ids. The repo uses immutable OIDC subjects ("repo:org@id/repo@id:..."), so a deleted and
   *  re-created repo or org with the same name cannot take the role. */
  orgId: number
  repoId: number
  /** GitHub environments of the repo that may deploy. */
  environments: string[]
}

// Deployed once from a computer (not by the workflow): what GitHub Actions needs to deploy into this account,
// and a resource group that lists everything tagged org=compassiondotdev (AWS console: Resource Groups).
// (myApplications/AppRegistry is closed to accounts that had not used it before July 2026; tags + resource
// groups are AWS's suggested replacement.)
export class GitHubStack extends Stack {
  constructor(scope: Construct, id: string, props: GitHubStackProps) {
    super(scope, id, props)

    new rg.CfnGroup(this, 'Group', {
      name: props.org,
      description: `Everything tagged org ${props.org} in this region`,
      resourceQuery: {
        type: 'TAG_FILTERS_1_0',
        query: { resourceTypeFilters: ['AWS::AllSupported'], tagFilters: [{ key: 'org', values: [props.org] }] },
      },
    })

    // One per account: GitHub Actions can sign in to AWS with short-lived tokens, no stored keys.
    const github = new iam.OidcProviderNative(this, 'GitHubOidc', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
    })

    // Only jobs that run in one of the repo's GitHub environments may take this role. Which branches may use an
    // environment is set on GitHub (main only), so pull requests and forks cannot deploy.
    const role = new iam.Role(this, 'DeployRole', {
      roleName: `${props.repo}-github-deploy`,
      description: `GitHub Actions deploys of ${props.org}/${props.repo}`,
      assumedBy: new iam.WebIdentityPrincipal(github.oidcProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': props.environments.map((e) => `repo:${props.org}@${props.orgId}/${props.repo}@${props.repoId}:environment:${e}`),
        },
      }),
    })
    // `cdk deploy` works through the roles made by `cdk bootstrap` (upload assets, look up, deploy).
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['sts:AssumeRole', 'sts:TagSession'],
      resources: ['deploy', 'file-publishing', 'lookup'].map((r) => `arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-${r}-role-${this.account}-${this.region}`),
    }))

    new CfnOutput(this, 'DeployRoleArn', { value: role.roleArn })
  }
}
