# CORTEXA go-live directions (Supabase Auth, Mailgun, Vercel)

Do these in this order. Production stays in demo mode until step 3, so nothing breaks while you work.
Never paste a secret value into the chat. When a step says "tell me when done", just say done.

Project facts: Supabase project `qbxvukizvfzjhdmfwzpf` (eu-west-1). Production site https://cortexa-office-topaz.vercel.app

## 1. Supabase Authentication
Open https://supabase.com/dashboard/project/qbxvukizvfzjhdmfwzpf then Authentication in the left menu. Menu labels move a little between dashboard versions; the setting names below are what to look for.

1. **Sign In / Providers, Email.** Email provider on. Confirm email on. Minimum password length 12. Save.
2. **URL Configuration.** Site URL: `https://cortexa-office-topaz.vercel.app`. Under Redirect URLs add `https://cortexa-office-topaz.vercel.app/**`. Save.
3. **Emails, Templates, Confirm signup.** Subject: `Your CORTEXA verification code`. Body must contain the code token, for example:
   `<p>Your CORTEXA Office verification code is:</p><h2>{{ .Token }}</h2><p>It expires shortly. If you did not create an account, ignore this email.</p>`
   Save.
4. **Emails, SMTP Settings** (do this after Mailgun step 2 below). Enable custom SMTP: host `smtp.eu.mailgun.org` (use `smtp.mailgun.org` if your Mailgun domain is in the US region), port `587`, username `postmaster@YOUR-MAILGUN-DOMAIN`, password = the SMTP password Mailgun gives you, sender email e.g. `no-reply@YOUR-MAILGUN-DOMAIN`, sender name `CORTEXA Office`. Save.
5. **Rate Limits.** After custom SMTP is on, raise the email rate limit to something sensible (for example 30 per hour) while we test.
6. **Attack protection / CAPTCHA.** Leave off for the rehearsal. It must be on before any public launch.

## 2. Mailgun
1. Sign in at https://app.mailgun.com. Sending, Domains, Add new domain. Use a subdomain you own, for example `mg.yourdomain.com`. Choose the EU region if you use the EU SMTP host above.
2. Mailgun shows DNS records (SPF TXT, DKIM TXT, and optionally CNAME and MX). Add them at the place that manages your domain's DNS, then press Verify in Mailgun. Wait until the domain shows Verified (this can take from minutes to a few hours).
3. Domain settings, SMTP credentials: reset or create the `postmaster` password and keep it for Supabase step 1.4.
4. Create a sending API key for this domain (Domain settings, Sending keys; or Settings, API security, API keys).
5. Supabase dashboard, Edge Functions, Secrets (or Project Settings, Edge Functions). Add these five secrets exactly:
   - `MAILGUN_API_KEY` = the key from step 4
   - `MAILGUN_DOMAIN` = `mg.yourdomain.com`
   - `MAILGUN_FROM` = `CORTEXA Office <no-reply@mg.yourdomain.com>`
   - `MAILGUN_REGION` = `eu` (or `us`)
   - `SITE_URL` = `https://cortexa-office-topaz.vercel.app`
   No redeploy of the function is needed.

## 3. Vercel (do this last)
Open the project `cortexa-office` in the `ominet-digital` team, Settings, Environment Variables. `VITE_SUPABASE_URL` is already there and correct.
1. Add `VITE_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_0sPFaIXlqDTsx47oRcc0iQ_X0rzJOD9` for Production (and Preview if you want previews live). This key is public by design; it is safe in the browser.
2. Add `VITE_DEMO_MODE` = `false` for the same environments.
3. Deployments, the latest production deployment, the three-dot menu, Redeploy. Untick "Use existing build cache" (Vite bakes these values in at build time).
4. After this, https://cortexa-office-topaz.vercel.app runs on the real backend: real sign-up, real organisations, no demo data. To go back, delete `VITE_DEMO_MODE` or set it to `true` and redeploy.

## 4. Tell me when done
Then: open the site, register a new organisation with your real email, and enter the code from the email. Tell me when you have done it. I will check the Auth logs and the database to confirm the whole chain worked, and then continue the rehearsal (invitation email, second user, core flows).
