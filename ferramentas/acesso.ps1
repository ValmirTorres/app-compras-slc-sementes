<#
  Cria ou renova o login de alguém no app Compras (gera uma senha provisória nova).

    .\ferramentas\acesso.ps1 -RepoDados DONO/app-compras-dados -Email pessoa@empresa -Nome "Nome da Pessoa" -Papel admin

  Papel: admin (vê tudo e pode "ver como" comprador ou solicitante), suprimentos (comprador) ou solicitante.
  Para quem já existe, -Nome e -Papel são opcionais: sem eles, só gera senha nova.
  Para corrigir o e-mail de alguém (mantém o histórico): -Email antigo@empresa -NovoEmail certo@empresa
  O token é pedido sem aparecer na tela e só existe enquanto o script roda.
#>
param(
  [Parameter(Mandatory = $true)][string]$RepoDados,
  [Parameter(Mandatory = $true)][string]$Email,
  [string]$Nome,
  [ValidateSet('admin', 'suprimentos', 'solicitante')][string]$Papel,
  [string]$NovoEmail
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$env:PYTHONIOENCODING = 'utf-8'
try {
  if (-not $env:COMPRAS_TOKEN) {
    $seguro = Read-Host 'Cole o token do GitHub e aperte Enter (ele não aparece na tela)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { $env:COMPRAS_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }
  if (-not $env:COMPRAS_TOKEN) { throw 'Sem token, nada feito.' }
  $argumentos = @('-E', '-P', 'ferramentas\compras.py', 'acesso', '--repo', $RepoDados, '--email', $Email)
  if ($Nome) { $argumentos += @('--nome', $Nome) }
  if ($Papel) { $argumentos += @('--papel', $Papel) }
  if ($NovoEmail) { $argumentos += @('--novo-email', $NovoEmail) }
  python @argumentos
  if ($LASTEXITCODE) { throw 'Não deu certo; veja a mensagem acima.' }
}
finally {
  Remove-Item Env:COMPRAS_TOKEN -ErrorAction SilentlyContinue
}
