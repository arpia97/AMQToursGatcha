$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

function Read-PrivateValue([string]$Prompt) {
    $secureValue = Read-Host $Prompt -AsSecureString
    return [System.Net.NetworkCredential]::new('', $secureValue).Password.Trim()
}

try {
    $nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
    if (-not $nodeExe) {
        $runtime = Get-AppxPackage 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1
        if ($runtime) { $nodeExe = Join-Path $runtime.InstallLocation 'dependencies/node/bin/node.exe' }
    }
    if (-not $nodeExe -or -not (Test-Path -LiteralPath 'node_modules/wrangler/bin/wrangler.js')) {
        throw 'Run this in the project checkout with Node and Wrangler installed.'
    }
    if (Test-Path -LiteralPath (Join-Path $env:APPDATA 'xdg.config/.wrangler/config/default.toml')) {
        if (-not (Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.wrangler/config/default.toml'))) {
            $env:USERPROFILE = Join-Path $env:APPDATA 'xdg.config'
        }
    }
    Write-Host 'Use the AMQ Tours creator account and its v2 client.'
    Write-Host 'OAuth redirect: https://amqtours.app/gacha/patreon-return'
    Write-Host 'Webhook: https://amqtours.app/gacha/api/patreon-webhook (members:create, members:update, members:delete)'
    $clientId = (Read-Host 'Patreon Client ID').Trim()
    $clientSecret = Read-PrivateValue 'Patreon Client Secret'
    $creatorToken = Read-PrivateValue "Creator's Access Token (used locally to find your campaign)"
    $webhookSecret = Read-PrivateValue 'Signing secret from the Patreon webhook'
    if (-not ($clientId -and $clientSecret -and $creatorToken -and $webhookSecret)) { throw 'All four values are required.' }
    $campaignResponse = Invoke-RestMethod -Uri 'https://www.patreon.com/api/oauth2/v2/campaigns?fields%5Bcampaign%5D=url' -Headers @{Authorization="Bearer $creatorToken"}
    $campaigns = @($campaignResponse.data)
    if ($campaigns.Count -ne 1) { throw 'Expected one creator campaign. Use the manual setup in docs/patreon-membership.md.' }
    $campaign = $campaigns[0]
    $page = [uri]$campaign.attributes.url
    if ($campaign.id -notmatch '^\d+$' -or $page.Scheme -ne 'https' -or $page.Host -notin @('patreon.com','www.patreon.com')) { throw 'Patreon did not return a valid campaign page.' }
    Write-Host "Campaign: $($page.AbsoluteUri)"
    if ((Read-Host 'Type ACTIVATE to switch new AMQ Tours memberships to this campaign') -cne 'ACTIVATE') { exit 0 }
    $bindings = @{PATREON_CLIENT_ID=$clientId; PATREON_CLIENT_SECRET=$clientSecret; PATREON_WEBHOOK_SECRET=$webhookSecret; PATREON_CAMPAIGN_ID=[string]$campaign.id; PATREON_PAGE_URL=$page.AbsoluteUri}
    $bindings | ConvertTo-Json -Compress | & $nodeExe node_modules/wrangler/bin/wrangler.js secret bulk --name amqtours-gatcha
    if ($LASTEXITCODE -ne 0) { throw 'Cloudflare did not confirm activation.' }
    Write-Host 'Patreon configured. Open Donator Membership from your AMQ Tours profile.'
} catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
}
