<#
  Dá valor de pedido às solicitações FICTÍCIAS que já têm pedido (só as criadas pela base de demonstração).
  Serve para o Painel mostrar valores executados enquanto os dados reais não chegam.

    .\ferramentas\valores-demo.ps1 -RepoDados DONO/app-compras-dados

  O token é pedido sem aparecer na tela e só existe enquanto o script roda.
#>
param(
  [Parameter(Mandatory = $true)][string]$RepoDados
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
  python -E -P ferramentas\compras.py valores-demo --repo $RepoDados
  if ($LASTEXITCODE) { throw 'Não deu certo; veja a mensagem acima.' }
}
finally {
  Remove-Item Env:COMPRAS_TOKEN -ErrorAction SilentlyContinue
}
