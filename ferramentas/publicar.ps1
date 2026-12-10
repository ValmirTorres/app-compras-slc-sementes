<#
  Publica o app Compras no GitHub Pages.

  Primeira vez (gera a base fictícia, envia os dados e publica a página):
    .\ferramentas\publicar.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes -AdminEmail seu.email@empresa -AdminNome "Seu Nome"

  Depois de mudar o código (só refaz e publica a página):
    .\ferramentas\publicar.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes -SoPagina

  O token é pedido sem aparecer na tela e só existe enquanto o script roda.
#>
param(
  [Parameter(Mandatory = $true)][string]$RepoDados,
  [Parameter(Mandatory = $true)][string]$RepoSite,
  [string]$AdminEmail,
  [string]$AdminNome,
  [switch]$SoPagina
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$env:PYTHONIOENCODING = 'utf-8'

function Invoke-Passo([string]$Titulo, [scriptblock]$Bloco) {
  Write-Host "`n== $Titulo" -ForegroundColor Cyan
  & $Bloco
  if ($LASTEXITCODE) { throw "Parou em: $Titulo" }
}

try {
  if (-not $env:COMPRAS_TOKEN) {
    $seguro = Read-Host 'Cole o token do GitHub e aperte Enter (ele não aparece na tela)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { $env:COMPRAS_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }
  if (-not $env:COMPRAS_TOKEN) { throw 'Sem token, nada feito.' }

  if (-not $SoPagina) {
    if (-not (Test-Path '.local\dados')) {
      if (-not $AdminEmail) { throw 'Na primeira publicação, informe -AdminEmail (e -AdminNome).' }
      Invoke-Passo 'Gerando a base fictícia cifrada' {
        python -E -P ferramentas\compras.py demo --admin-email $AdminEmail --admin-nome $(if ($AdminNome) { $AdminNome } else { $AdminEmail.Split('@')[0] })
      }
      Write-Host 'Anote a senha provisória acima antes de continuar.' -ForegroundColor Yellow
      Read-Host 'Aperte Enter quando tiver anotado' | Out-Null
    }
    Invoke-Passo "Enviando os dados para $RepoDados" { python -E -P ferramentas\compras.py enviar --repo $RepoDados }
  }

  Invoke-Passo 'Construindo a página' { python -E -P ferramentas\compras.py construir --repo $RepoDados }
  Invoke-Passo 'Conferindo que tudo está cifrado' { python -E -P ferramentas\compras.py conferir }

  Invoke-Passo "Publicando a página em $RepoSite" {
    git config http.sslBackend schannel   # usa os certificados do Windows (rede da empresa)
    if (-not ((git remote) -contains 'origin')) { git remote add origin "https://github.com/$RepoSite.git" }
    git add index.html
    git diff --cached --quiet
    if ($LASTEXITCODE) {
      git commit -q -m "Publica a página" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
    }
    git push -u origin main
  }

  $dono, $nome = $RepoSite.Split('/')
  Write-Host "`nPronto." -ForegroundColor Green
  Write-Host "Se ainda não ativou: no GitHub, $RepoSite > Settings > Pages > Deploy from a branch > main > / (root) > Save."
  Write-Host "Endereço: https://$($dono.ToLower()).github.io/$nome/"
}
finally {
  Remove-Item Env:COMPRAS_TOKEN -ErrorAction SilentlyContinue
}
