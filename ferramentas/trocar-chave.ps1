<#
  Troca a chave mestra do app Compras. Use quando sair alguém em quem não se confia mais, ou se a chave,
  uma senha ou o token tiver vazado.

    .\ferramentas\trocar-chave.ps1 -RepoDados DONO/app-compras-dados -RepoSite DONO/app-compras-slc-sementes

  Antes: gere um token novo no GitHub e apague o antigo. O token é pedido sem aparecer na tela.
  O que acontece: todos os dados são cifrados com uma chave nova, cada pessoa com acesso ganha uma senha provisória
  (mostrada aqui, uma vez) e a página é reconstruída e publicada. Quem estiver com o app aberto precisa entrar de novo.
#>
param(
  [Parameter(Mandatory = $true)][string]$RepoDados,
  [Parameter(Mandatory = $true)][string]$RepoSite
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$env:PYTHONIOENCODING = 'utf-8'
try {
  Remove-Item Env:COMPRAS_TOKEN -ErrorAction SilentlyContinue
  $seguro = Read-Host 'Cole o token NOVO do GitHub e aperte Enter (ele não aparece na tela)' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
  try { $env:COMPRAS_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  if (-not $env:COMPRAS_TOKEN) { throw 'Sem token, nada feito.' }
  python -E -P ferramentas\compras.py trocar-chave --repo $RepoDados
  if ($LASTEXITCODE) { throw 'A chave não foi trocada; veja a mensagem acima.' }
  Write-Host 'Anote as senhas provisórias acima antes de continuar.' -ForegroundColor Yellow
  Read-Host 'Aperte Enter quando tiver anotado' | Out-Null
  & "$PSScriptRoot\publicar.ps1" -RepoDados $RepoDados -RepoSite $RepoSite -SoPagina
}
finally {
  Remove-Item Env:COMPRAS_TOKEN -ErrorAction SilentlyContinue
}
