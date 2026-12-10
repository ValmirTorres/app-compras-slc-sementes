# Compras · SLC Sementes

App de requisições de compra da área: quem precisa pede, o comprador junta os pedidos em RCs no SAP,
Suprimentos emite o pedido e todo mundo acompanha até a entrega.

Roda no **GitHub Pages**, sem servidor e sem banco de dados externo (nada de Supabase, Firebase etc.).
O próprio GitHub guarda os dados, **criptografados**.

## Como funciona

| Peça | Onde fica | O que tem |
|---|---|---|
| Página (`index.html`) | este repositório, publicado no GitHub Pages | o app inteiro, criptografado. Sem senha, só aparece a tela de entrada. |
| Dados | ramo `dados` de um **segundo repositório** (o de dados) | solicitações, cadastros e anexos, cada arquivo criptografado (AES-256-GCM). |
| Acessos | `chaves.json` no repositório de dados | para cada pessoa, a chave do app "embrulhada" com a senha dela (PBKDF2, 600 mil iterações). Ninguém guarda senhas. |

- Ao entrar, o navegador usa e-mail e senha para abrir a chave, decifra o app e os dados.
- Quando alguém grava algo, o app manda o arquivo cifrado para o repositório de dados pela API do GitHub.
- As outras pessoas recebem a mudança em até 20 segundos, sem recarregar.
- Se duas pessoas gravam ao mesmo tempo, o GitHub recusa a segunda, e o app relê e reaplica a mudança. Nada se perde.
- O token de gravação no GitHub vai **dentro** da página criptografada. Ele só dá acesso ao repositório de dados.

## O que é preciso saber (segurança)

- **Tudo que está no GitHub é texto cifrado.** Sem a senha de alguém com acesso, não dá para ler nada.
- **Quem entra consegue tecnicamente ler tudo.** A regra "o solicitante só vê as próprias" é da tela, não da criptografia. Um usuário com conhecimento técnico consegue extrair a chave e o token. Dê acesso só a quem é da área.
- **Senhas fracas podem ser quebradas fora do ar.** Como o `chaves.json` é público, uma senha curta pode ser adivinhada por tentativa. O app exige pelo menos 10 caracteres.
- **Tirar o acesso de alguém** impede o login, mas a pessoa pode ter guardado a chave. Se sair alguém que não é de confiança, gere um token novo e reconstrua a página (veja "Trocar o token").

## Primeira publicação

Pré-requisitos: Python 3.11+ com `pip install cryptography`, e Git.

1. **Crie dois repositórios públicos** no GitHub:
   - o do site (este);
   - o de dados, por exemplo `app-compras-dados`. Marque **Add a README**, porque ele não pode nascer vazio.
2. **Proteja o repositório de dados.** Em *Settings → Rules → Rulesets → New branch ruleset*:
   - Target: *All branches*.
   - Marque **Restrict deletions** e **Block force pushes**.
   - Não coloque ninguém em *Bypass list*.

   Assim, nem o token consegue apagar o histórico.
3. **Crie o token.** Em *Settings (do seu perfil) → Developer settings → Fine-grained tokens → Generate new token*:
   - Repository access: *Only select repositories*, só o repositório de **dados**.
   - Permissions → Repository permissions → **Contents: Read and write**. Nada mais.
   - Validade: a maior que a empresa permitir. Anote a data para trocar antes de vencer.
4. **Gere os dados a partir do histórico.** Num terminal PowerShell, na pasta deste repositório:
   ```powershell
   python ferramentas\compras.py migrar --db ..\controle-rc\instance\controle_rc.db --admin-email SEU.EMAIL@empresa --admin-nome "Seu Nome"
   ```
   O comando mostra a sua **senha provisória** uma única vez. No primeiro acesso você cria a sua.
5. **Envie os dados e gere a página.** O token fica só nesta janela do terminal:
   ```powershell
   $env:COMPRAS_TOKEN = "cole_o_token_aqui"
   python ferramentas\compras.py enviar --repo DONO/app-compras-dados
   python ferramentas\compras.py construir --repo DONO/app-compras-dados
   ```
6. **Publique o site.** Faça commit e push do `index.html`. Depois, em *Settings → Pages* do repositório do site, escolha *Deploy from a branch*, `main`, pasta `/ (root)`.
7. Entre no endereço do Pages com o seu e-mail e a senha provisória. Em **Pessoas e acessos**, dê acesso aos outros.

## Guarde a chave mestra

`.local/chave-mestra.txt` é a chave que cifra tudo. Ela **não** vai para o GitHub (está no `.gitignore`).
Guarde uma cópia num lugar seguro. Sem ela não dá para gerar uma página nova; os dados continuam abrindo pelas senhas das pessoas, mas a manutenção fica travada.

## Atualizar o app (mudanças no código)

Edite os arquivos em `fonte/` e rode:
```powershell
python ferramentas\compras.py construir --repo DONO/app-compras-dados
```
Depois faça commit e push do `index.html`. Se `COMPRAS_TOKEN` não estiver definido, o comando reaproveita o token que já está na página atual.

## Trocar o token

Quando o token vencer, ou se precisar cortar alguém:
1. Gere um token novo (passo 3) e apague o antigo no GitHub.
2. Rode `construir` com `$env:COMPRAS_TOKEN` definido.
3. Publique o `index.html`.

## Testar localmente, sem internet

```powershell
$env:COMPRAS_SENHA_TESTE = "uma-senha-de-teste"
python ferramentas\compras.py --pasta .local\teste migrar --db ..\controle-rc\instance\controle_rc.db --teste
$env:COMPRAS_TOKEN = "teste-local"
python ferramentas\compras.py --pasta .local\teste construir --repo teste/compras --api http://localhost:5080/api --raw http://localhost:5080/raw --saida .local\teste\index.html
python ferramentas\compras.py --pasta .local\teste servidor
```
Abra http://localhost:5080. Estas contas usam a senha de teste:
- `admin@exemplo.com`
- `compras@exemplo.com`
- `solicitante@exemplo.com`

O servidor simula a API do GitHub e grava em `.local/teste/servidor/`.

## Estrutura

- `fonte/casca.html`: tela de entrada, a única parte não cifrada.
- `fonte/cripto.js`: criptografia no navegador (WebCrypto).
- `fonte/armazenamento.js`: o GitHub como banco de dados (leitura incremental, gravação com reaplicação em conflito).
- `fonte/regras.js`: status, prazos, urgência e permissões.
- `fonte/app.js`: telas do solicitante, do comprador, painel, histórico e administração.
- `fonte/app.css`: identidade visual SLC Sementes, com tema claro e escuro.
- `ferramentas/compras.py`: migração, construção, envio e servidor de teste.
