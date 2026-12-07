// The CDK app: the shared GitHub stack and one inventory stack per stage.
//   npx cdk deploy compassiondotdev-github          once, from a computer
//   npx cdk deploy inventory-staging                 (normally done by GitHub Actions)
import { App, Tags } from 'aws-cdk-lib'
import { GitHubStack } from '../lib/github-stack.ts'
import { InventoryStack } from '../lib/inventory-stack.ts'

const app = new App()
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'eu-west-1' }
const ctx = (k: string) => app.node.tryGetContext(k) as string | undefined
Tags.of(app).add('org', 'compassiondotdev') // groups everything in the "compassiondotdev" resource group

new GitHubStack(app, 'compassiondotdev-github', {
  env, org: 'compassiondotdev', orgId: 365887235, repo: 'inventory', repoId: 1486800952, environments: ['staging', 'production'],
  description: 'GitHub Actions access and the compassiondotdev resource group',
})

for (const stage of ['staging', 'production']) {
  const stack = new InventoryStack(app, `inventory-${stage}`, {
    env, stage,
    description: `Equipment inventory (${stage})`,
    terminationProtection: stage === 'production',
    frontendOnS3: ctx('frontend') !== 'netlify',
    appUrl: ctx(`appUrl:${stage}`),
    allowedOrigin: ctx(`allowedOrigin:${stage}`),
  })
  Tags.of(stack).add('project', 'inventory')
  Tags.of(stack).add('stage', stage)
}
