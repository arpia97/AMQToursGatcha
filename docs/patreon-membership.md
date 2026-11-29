# Activate Patreon membership

Use the Patreon account that owns the published AMQ Tours campaign. The membership button on both sites opens the public creator page immediately. Once the steps below are complete, players on any active paid tier can link their AMQ Tours profile to receive Donator. [AMQ Tours on Patreon](https://www.patreon.com/cw/arpia97)

1. Create a v2 client under **Clients & API Keys**. Enter `https://amqtours.app/gacha/patreon-return` as the redirect URI. [Patreon clients](https://www.patreon.com/portal/registration/register-clients)
2. Create a webhook for that same creator at `https://amqtours.app/gacha/api/patreon-webhook`. Select `members:create`, `members:update` and `members:delete`. Keep its signing secret. [Patreon webhooks](https://www.patreon.com/portal/registration/register-webhooks)
3. Run `tools\patreon-live.cmd` from the release checkout. Enter the Client ID, Client Secret, Creator's Access Token and webhook secret into its local prompts. It gets the campaign ID and public URL from Patreon and asks you to confirm the page before enabling the switch. Only the five Worker bindings below go to Cloudflare.
4. From a signed-in Gacha or Play profile, open **Donator Membership → Connect Patreon**. Check with a paying member that the same AMQ Tours profile receives the title and perks. A free member can link and will become eligible when they join a paid tier.

For manual configuration, open **Cloudflare → Workers & Pages → amqtours-gatcha → Settings → Variables and Secrets**. Set the client ID as `PATREON_CLIENT_ID`, the numeric campaign ID as `PATREON_CAMPAIGN_ID`, and the public creator page as `PATREON_PAGE_URL`. Store `PATREON_CLIENT_SECRET` and `PATREON_WEBHOOK_SECRET` as encrypted secrets. Deploy the settings together.

Signed events schedule a fresh membership check. A daily check catches missed events. A transient Patreon outage allows up to 48 hours from the last successful verification. Players can reauthorize from their profile if their token expires or the client secret is rotated.

Existing PayPal passes and paid subscription periods continue to grant access. Existing PayPal subscriptions renew until the subscriber cancels them in PayPal. Players who switch providers should review their automatic payments. [Manage PayPal automatic payments](https://www.paypal.com/myaccount/autopay/)
