# Security and operator access

## Public deployment boundary

The public deployment exposes the product story, catalog, health/configuration status, and a rate-limited scenario lab. Scenario replays use unique per-run memory banks and do not write into the shared operator bank.

Interactive incident runs, postmortem teaching, memory inspection, graph inspection, session history, reflection, and reset are operator-only. These routes fail closed when operator authentication is not configured.

The initial operator implementation is deliberately single-operator. It is not a user-registration system and does not provide tenant isolation. Do not use it as a multi-customer SaaS identity layer.

## Configure the operator account

Set these environment variables on the server deployment:

- `RELAPSE_ADMIN_EMAIL`: operator login email.
- `RELAPSE_ADMIN_PASSWORD_SALT`: 32 hexadecimal characters (16 random bytes).
- `RELAPSE_ADMIN_PASSWORD_SCRYPT`: 128 hexadecimal characters (64-byte scrypt verifier).
- `RELAPSE_AUTH_SECRET`: independent random signing secret, at least 32 characters.

Generate a salt and verifier without putting the password in shell history:

```bash
node --input-type=module -e "import {randomBytes,scryptSync} from 'node:crypto';import {createInterface} from 'node:readline';const rl=createInterface({input:process.stdin,output:process.stdout});rl.question('Operator password: ',p=>{const salt=randomBytes(16).toString('hex');console.log('RELAPSE_ADMIN_PASSWORD_SALT='+salt);console.log('RELAPSE_ADMIN_PASSWORD_SCRYPT='+scryptSync(p,salt,64).toString('hex'));rl.close()})"
```

Generate a separate signing secret:

```bash
openssl rand -hex 32
```

Set all four values as encrypted environment variables in Render. Never commit them to Git. Restart/redeploy the service after configuring them.

## Session properties

- Password verification uses scrypt and constant-time comparison.
- Sessions are HMAC-SHA256 signed and expire after eight hours.
- The session cookie is HttpOnly, SameSite=Strict, and Secure in production.
- There is no public sign-up or password reset endpoint.
- Logout expires the cookie.

## Current limitations

- Authentication is single-operator, not multi-user.
- Rate limits are process-local. They do not coordinate across multiple instances and reset on restart.
- PostgreSQL support is optional. Enabling it requires a separately provisioned database, migration-role credentials, and restricted runtime-role credentials.
- The existing PostgreSQL schema currently seeds a demo workspace/user and is not yet wired to the single-operator login as a per-user identity model.
- No live infrastructure credentials or remediation execution are part of this application.

Before exposing the service to customers, add a proper identity provider, tenant-scoped database sessions and policies, distributed rate limiting, audit retention, CSRF/origin validation, secret rotation, and operational monitoring.
