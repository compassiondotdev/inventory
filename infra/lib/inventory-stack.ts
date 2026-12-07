import { execFileSync } from 'node:child_process'
import * as path from 'node:path'
import {
  AssetHashType, CfnOutput, DockerImage, Duration, Fn, RemovalPolicy, Stack, type StackProps,
} from 'aws-cdk-lib'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as events from 'aws-cdk-lib/aws-events'
import * as targets from 'aws-cdk-lib/aws-events-targets'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'
import type { Construct } from 'constructs'

const ROOT = path.resolve(import.meta.dirname, '../..')

export interface InventoryStackProps extends StackProps {
  /** staging or production. Production keeps its data when the stack or a resource is removed. */
  stage: string
  /** Host the frontend from this stack: private S3 bucket behind CloudFront, HTTPS (default). false: host web/ elsewhere, e.g. Netlify. */
  frontendOnS3?: boolean
  /** Frontend address when it is not hosted by this stack (used for links in Excel and in the invite email). */
  appUrl?: string
  /** Browser origin allowed to call the API; defaults to the stack's own website, or "*" without one. */
  allowedOrigin?: string
  timeZone?: string
}

// One Go Lambda (API behind a function URL + the daily backup), DynamoDB, S3 for photos and backups,
// a Cognito user pool (invite only) and, optionally, the frontend: a private S3 bucket served over HTTPS by CloudFront.
export class InventoryStack extends Stack {
  constructor(scope: Construct, id: string, props: InventoryStackProps) {
    super(scope, id, props)
    const prod = props.stage === 'production'
    const keep = prod ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY

    // ------------------------------------------------------------ frontend hosting (address needed below)
    // The bucket stays private; only CloudFront may read it (origin access control). CloudFront serves the
    // site over HTTPS on its own *.cloudfront.net address (plain http:// is redirected).
    const site = props.frontendOnS3 === false ? undefined : new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY, // only holds the build; every deploy uploads it again
      autoDeleteObjects: true,
    })
    const cdn = site && new cloudfront.Distribution(this, 'Cdn', {
      comment: `Inventory frontend (${props.stage})`,
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100, // Europe + North America edges
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: new cloudfront.ResponseHeadersPolicy(this, 'Headers', {
          comment: 'Security headers for the inventory frontend',
          securityHeadersBehavior: {
            strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: true, override: true },
            contentTypeOptions: { override: true },
            frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
            referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
          },
        }),
      },
    })
    const siteOrigin = cdn ? `https://${cdn.distributionDomainName}` : undefined
    const appUrl = props.appUrl || (siteOrigin ? `${siteOrigin}/` : '')
    const origin = props.allowedOrigin || siteOrigin || '*'

    // ------------------------------------------------------------ data
    const table = new dynamodb.Table(this, 'Table', {
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: prod,
      removalPolicy: keep,
    })
    table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: dynamodb.AttributeType.STRING },
    })

    const data = new s3.Bucket(this, 'DataBucket', {
      versioned: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      removalPolicy: keep,
      autoDeleteObjects: !prod,
      cors: [{ allowedMethods: [s3.HttpMethods.GET, s3.HttpMethods.PUT, s3.HttpMethods.HEAD], allowedOrigins: [origin], allowedHeaders: ['*'], maxAge: 3000 }],
      lifecycleRules: [
        { id: 'daily-backups', prefix: 'backups/daily/', expiration: Duration.days(31) },
        { id: 'exports', prefix: 'exports/', expiration: Duration.days(7) },
        { id: 'imports', prefix: 'imports/', expiration: Duration.days(7) },
        { id: 'old-versions', noncurrentVersionExpiration: Duration.days(90), abortIncompleteMultipartUploadAfter: Duration.days(7), expiredObjectDeleteMarker: true },
      ],
    })

    // ------------------------------------------------------------ sign-in (invite only)
    const users = new cognito.UserPool(this, 'Users', {
      userPoolName: id,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true }, fullname: { required: false, mutable: true } },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: false, tempPasswordValidity: Duration.days(7) },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      featurePlan: cognito.FeaturePlan.ESSENTIALS, // needed for refresh token rotation
      mfa: cognito.Mfa.OFF,
      deletionProtection: prod,
      removalPolicy: keep,
      userInvitation: {
        emailSubject: 'Your inventory account',
        emailBody: Fn.join('', [
          'You have been given an account for the media & sound inventory.<br><br>',
          'Open ', appUrl || 'the app', ' and sign in with<br>',
          'email: {username}<br>temporary password: {####}<br><br>',
          'You will then choose your own password. The temporary password works for 7 days.',
        ]),
      },
    })
    const client = users.addClient('Web', {
      userPoolClientName: 'web',
      generateSecret: false, // a browser app cannot keep a secret
      authFlows: { userSrp: true }, // the password never leaves the browser
      disableOAuth: true, // the app's own sign-in form talks to Cognito directly, no hosted UI
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      refreshTokenRotationGracePeriod: Duration.seconds(30),
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    })

    // ------------------------------------------------------------ the function
    const logGroup = new logs.LogGroup(this, 'Logs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY })
    const fn = new lambda.Function(this, 'Function', {
      description: `Inventory API and daily backup (${props.stage})`,
      runtime: lambda.Runtime.PROVIDED_AL2023,
      architecture: lambda.Architecture.ARM_64,
      handler: 'bootstrap',
      memorySize: 512,
      timeout: Duration.seconds(60),
      logGroup,
      code: goCode(),
      environment: {
        TABLE_NAME: table.tableName,
        BUCKET_NAME: data.bucketName,
        COGNITO_USER_POOL_ID: users.userPoolId,
        COGNITO_CLIENT_ID: client.userPoolClientId,
        ALLOWED_ORIGIN: origin,
        APP_TIMEZONE: props.timeZone || 'Europe/Amsterdam',
        APP_URL: appUrl,
      },
    })
    fn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query'],
      resources: [table.tableArn, `${table.tableArn}/index/*`],
    }))
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], resources: [data.arnForObjects('*')] }))
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [data.bucketArn] }))

    // The function checks the Cognito token itself, so the URL is open to the internet.
    const url = fn.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE })

    new events.Rule(this, 'BackupSchedule', {
      description: 'Daily inventory backup (Excel + JSON) at 02:00 UTC',
      schedule: events.Schedule.cron({ minute: '0', hour: '2' }),
      targets: [new targets.LambdaFunction(fn, { event: events.RuleTargetInput.fromObject({ action: 'backup' }) })],
    })

    // ------------------------------------------------------------ publish the frontend
    if (site && cdn) {
      new s3deploy.BucketDeployment(this, 'Frontend', {
        destinationBucket: site,
        distribution: cdn, // clears CloudFront's copies after each upload, so the new version shows at once
        distributionPaths: ['/*'],
        sources: [
          webCode(),
          // written last, so it replaces the placeholder from the build
          s3deploy.Source.data('config.js', Fn.join('', [
            '// Written at deploy time by the inventory stack.\n',
            'window.INVENTORY_API = "', url.url, '";\n',
            'window.INVENTORY_AUTH = { userPoolId: "', users.userPoolId, '", clientId: "', client.userPoolClientId, '" };\n',
          ])),
        ],
        cacheControl: [s3deploy.CacheControl.noCache()], // browsers check for a new version each visit (cheap: 304s)
        memoryLimit: 512,
      })
    }

    // ------------------------------------------------------------ outputs (scripts/admin.sh and invite.sh read these)
    new CfnOutput(this, 'ApiUrl', { value: url.url })
    new CfnOutput(this, 'FrontendUrl', { value: appUrl || 'host web/ yourself (e.g. Netlify)' })
    new CfnOutput(this, 'FrontendBucket', { value: site?.bucketName || '' })
    new CfnOutput(this, 'DistributionId', { value: cdn?.distributionId || '' })
    new CfnOutput(this, 'TableName', { value: table.tableName })
    new CfnOutput(this, 'BucketName', { value: data.bucketName })
    new CfnOutput(this, 'FunctionName', { value: fn.functionName })
    new CfnOutput(this, 'UserPoolId', { value: users.userPoolId })
    new CfnOutput(this, 'UserPoolClientId', { value: client.userPoolClientId })
  }
}

// The Go binary, built on this computer when Go is installed (as in CI), otherwise in a Go container.
function goCode() {
  const args = ['build', '-tags', 'lambda.norpc', '-trimpath', '-ldflags=-s -w', '-o']
  return lambda.Code.fromAsset(ROOT, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image: DockerImage.fromRegistry('public.ecr.aws/docker/library/golang:1'),
      environment: { GOOS: 'linux', GOARCH: 'arm64', CGO_ENABLED: '0', GOFLAGS: '-buildvcs=false' },
      command: ['go', ...args, '/asset-output/bootstrap', './cmd/inventory'],
      local: {
        tryBundle(out) {
          try { execFileSync('go', ['version'], { stdio: 'ignore' }) } catch { return false }
          execFileSync('go', [...args, path.join(out, 'bootstrap'), './cmd/inventory'], {
            cwd: ROOT, stdio: 'inherit',
            env: { ...process.env, GOOS: 'linux', GOARCH: 'arm64', CGO_ENABLED: '0', GOFLAGS: '-buildvcs=false' },
          })
          return true
        },
      },
    },
  })
}

// The React build of frontend/, made with the local Node.js, otherwise in a Node container.
function webCode() {
  const dir = path.join(ROOT, 'frontend')
  return s3deploy.Source.asset(dir, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image: DockerImage.fromRegistry('public.ecr.aws/docker/library/node:24'),
      command: ['bash', '-c', 'npm ci --no-audit --no-fund && npx vite build --outDir /asset-output --emptyOutDir'],
      local: {
        tryBundle(out) {
          try { execFileSync('npm', ['--version'], { stdio: 'ignore' }) } catch { return false }
          execFileSync('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir, stdio: 'inherit' })
          execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: dir, stdio: 'inherit' })
          return true
        },
      },
    },
  })
}
